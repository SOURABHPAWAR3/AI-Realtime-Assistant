// Load environment variables
require("dotenv").config();

const http = require("http");
const fs = require("fs");
const path = require("path");
const WebSocket = require("ws");
const { exec } = require("child_process");
const { promisify } = require("util");

const execAsync = promisify(exec);

// Load API key from environment variable
const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
if (!OPENAI_API_KEY) {
    console.error("❌ ERROR: OPENAI_API_KEY environment variable not set!");
    console.error("   Please create a .env file with: OPENAI_API_KEY=your_key_here");
    process.exit(1);
}

// Load HeyGen API key from environment variable
const HEYGEN_API_KEY = process.env.HEYGEN_API_KEY;

const server = http.createServer((req, res) => {
    // Handle HeyGen token endpoint
    if (req.url === "/api/heygen/token" && req.method === "GET") {
        if (!HEYGEN_API_KEY) {
            console.error("❌ HEYGEN_API_KEY not set in environment variables");
            res.writeHead(500, { 
                "Content-Type": "application/json",
                "Access-Control-Allow-Origin": "*"
            });
            res.end(JSON.stringify({ error: "HEYGEN_API_KEY not set in environment variables" }));
            return;
        }

        console.log("📤 Fetching HeyGen token from API...");
        console.log("📤 Using API key:", HEYGEN_API_KEY ? `${HEYGEN_API_KEY.substring(0, 10)}...` : "NOT SET");

        const axios = require("axios");
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

        (async () => {
            const maxAttempts = 3;
            const delays = [0, 500, 1500];
            let lastError = null;

            for (let attempt = 1; attempt <= maxAttempts; attempt++) {
                try {
                    if (attempt > 1) {
                        console.log(`🔄 Retry ${attempt}/${maxAttempts}...`);
                    }
                    const response = await axios.post("https://api.heygen.com/v1/streaming.create_token", {}, {
                        headers: {
                            "x-api-key": HEYGEN_API_KEY,
                            "Content-Type": "application/json"
                        },
                        timeout: 8000
                    });

                    console.log(`📥 HeyGen API response status: ${response.status}`);
                    console.log(`📥 HeyGen API response data:`, JSON.stringify(response.data).substring(0, 200));
                    
                    const data = response.data;
                    const token = data.data?.token || data.token || data.access_token;
                    
                    if (!token) {
                        throw new Error("Token not found in HeyGen API response");
                    }
                    
                    console.log("✅ Token extracted successfully:", token.substring(0, 50) + "...");
                    
                    res.writeHead(200, { 
                        "Content-Type": "application/json",
                        "Access-Control-Allow-Origin": "*"
                    });
                    res.end(JSON.stringify({ token }));
                    return;
                } catch (error) {
                    lastError = error;
                    const isDns = error.code === 'ENOTFOUND' || (error.message && error.message.includes('ENOTFOUND'));
                    const status = error.response?.status;
                    const is5xx = status && status >= 500;
                    const shouldRetry = (attempt < maxAttempts) && (isDns || is5xx);

                    console.error(`❌ Error fetching HeyGen token (attempt ${attempt}/${maxAttempts}):`, error.message);
                    if (error.response) {
                        console.error("❌ Response status:", error.response.status);
                        console.error("❌ Response data:", JSON.stringify(error.response.data).substring(0, 200));
                    }
                    if (!shouldRetry) break;
                    await sleep(delays[attempt]);
                }
            }

            const errorMessage = lastError?.response?.data?.message
                || lastError?.response?.data?.error
                || lastError?.message
                || "Failed to fetch token from HeyGen API";

            res.writeHead(500, { 
                "Content-Type": "application/json",
                "Access-Control-Allow-Origin": "*"
            });
            res.end(JSON.stringify({ 
                error: errorMessage,
                details: process.env.NODE_ENV === "development" ? (lastError?.response?.data || lastError?.stack) : undefined
            }));
        })();
        return;
    }

    let filePath = path.join(__dirname, "web", req.url === "/" ? "index.html" : req.url);
    const extname = String(path.extname(filePath)).toLowerCase();
    const mimeTypes = {
        ".html": "text/html",
        ".js": "text/javascript",
        ".css": "text/css",
        ".json": "application/json",
        ".png": "image/png",
        ".jpg": "image/jpg",
        ".gif": "image/gif",
        ".wav": "audio/wav",
        ".ico": "image/x-icon"
    };
    const contentType = mimeTypes[extname] || "application/octet-stream";

    fs.readFile(filePath, (error, content) => {
        if (error) {
            res.writeHead(error.code === "ENOENT" ? 404 : 500, { "Content-Type": "text/plain" });
            res.end(error.code === "ENOENT" ? "404 Not Found" : "Server Error: " + error.code);
        } else {
            res.writeHead(200, { "Content-Type": contentType });
            res.end(content, "utf-8");
        }
    });
});

const wss = new WebSocket.Server({ server, path: "/ws/chat" });

wss.on("connection", (ws) => {
    console.log("Browser connected via WebSocket");

    let openaiWS = null;
    let openaiWSReady = false;
    let sessionReady = false; // Track if session is created and ready
    let messageQueue = [];
    let dbAnswerSent = false; // Track if we sent a DB answer to avoid duplicates
    let audioChunkCount = 0; // Track audio chunks received
    let audioBufferCommitted = false; // Track if buffer was already committed by VAD
    let pendingConversationItems = new Map(); // Track conversation items waiting for transcription
    let responseCreatedByUs = false; // Track if we created the response (don't cancel our own)
    
    // Interruption handling state
    let isAISpeaking = false; // Track if AI is currently speaking
    let isUserSpeaking = false; // Track if user is currently speaking
    let currentResponseId = null; // Track current OpenAI response ID to cancel if needed

    function initOpenAIWS() {
        if (openaiWS) return;

        // Connect to OpenAI Realtime API
        // Note: Transcription might not be available when VAD auto-commits
        // We use browser Speech Recognition as fallback for RAG
        // Add instructions parameter to URL for English responses
        const wsUrl = "wss://api.openai.com/v1/realtime?model=gpt-4o-realtime-preview";
        openaiWS = new WebSocket(wsUrl, {
            headers: { 
                Authorization: `Bearer ${OPENAI_API_KEY}`,
                "OpenAI-Beta": "realtime=v1"
            }
        });

        openaiWS.onopen = () => {
            console.log("✅ Connected to OpenAI Realtime WS");
            openaiWSReady = true;
            
            // Note: Session is auto-configured on connection
            // We can update it later if needed, but let's test without explicit session.update first
            
            // Wait for session to be ready before sending queued messages
            // Session will be created shortly after connection
            setTimeout(() => {
                const queuedCount = messageQueue.length;
                if (queuedCount > 0 && sessionReady) {
                    console.log(`📤 Sending ${queuedCount} queued messages to OpenAI...`);
                    while (messageQueue.length) {
                        try {
                            const msg = messageQueue.shift();
                            openaiWS.send(msg);
                        } catch (err) {
                            console.error("❌ Error sending queued message:", err);
                        }
                    }
                } else if (queuedCount > 0) {
                    console.warn(`⚠️ ${queuedCount} messages queued but session not ready yet`);
                }
            }, 1000); // Wait 1 second for session to be created
        };

        openaiWS.onmessage = (evt) => {
            const msg = JSON.parse(evt.data);
            
            // Debug: Log all message types to see what we're receiving
            if (msg.type && !msg.type.includes("delta") && msg.type !== "response.audio.delta") {
                // Only log non-delta messages to avoid spam
                if (msg.type.includes("transcription") || msg.type.includes("conversation") || msg.type.includes("response")) {
                    console.log(`📨 Received: ${msg.type}`);
                    // If it's a transcription-related event, log the full message
                    if (msg.type.includes("transcription")) {
                        console.log("🔍 Transcription event details:", JSON.stringify(msg, null, 2));
                    }
                }
            }
            
            // Handle transcription (STT) - this is the main transcription event
            if (msg.type === "input_audio_buffer.transcription") {
                if (msg.text) {
                    console.log("🎙️ Transcription received (input_audio_buffer.transcription):", msg.text);
                    ws.send(JSON.stringify({ type: "transcription", text: msg.text }));
                    // Add English instruction before RAG check
                    if (openaiWSReady && openaiWS && sessionReady) {
                        sendToOpenAI({
                            type: "conversation.item.create",
                            item: {
                                type: "message",
                                role: "system",
                                content: [
                                    {
                                        type: "input_text",
                                        text: "CRITICAL: Respond in English only. Never Spanish, Indonesian, or any other language."
                                    }
                                ]
                            }
                        });
                    }
                    // After transcription, check RAG first
                    // Note: OpenAI Realtime might auto-create response, but we'll override if DB has answer
                    handleQueryWithRAG(msg.text, ws);
                } else {
                    console.warn("⚠️ Transcription event received but text is empty");
                    console.log("🔍 Full transcription message:", JSON.stringify(msg, null, 2));
                }
            }
            
            // Also check for transcription with different field names
            if (msg.type === "input_audio_buffer.transcription" && msg.transcript) {
                console.log("🎙️ Transcription (transcript field):", msg.transcript);
                ws.send(JSON.stringify({ type: "transcription", text: msg.transcript }));
                handleQueryWithRAG(msg.transcript, ws);
            }
            
            // Also check for conversation item with transcription
            if (msg.type === "conversation.item.input_audio_buffer.transcription.completed") {
                if (msg.transcript) {
                    console.log("🎙️ Transcription from conversation item:", msg.transcript);
                    ws.send(JSON.stringify({ type: "transcription", text: msg.transcript }));
                    handleQueryWithRAG(msg.transcript, ws);
                }
            }
            
            // Handle when audio buffer is committed
            if (msg.type === "input_audio_buffer.committed") {
                console.log("✅ Audio buffer committed, waiting for transcription...");
                // Reset flag after commit
                audioBufferCommitted = false;
                // Transcription should come automatically if configured in session
            }
            
            // Handle when conversation item is added (contains user input)
            if (msg.type === "conversation.item.added") {
                if (msg.item && msg.item.id) {
                    console.log("💬 Conversation item added, type:", msg.item.type, "id:", msg.item.id);
                    // Store item to check later for transcription
                    pendingConversationItems.set(msg.item.id, msg.item);
                    
                    // Debug: log the full item structure
                    if (msg.item.content) {
                        console.log("📦 Item content:", JSON.stringify(msg.item.content, null, 2));
                    }
                    
                    // Check if it's a message with transcription
                    if (msg.item.type === "message" && msg.item.content) {
                        // Look for transcription in content
                        for (const content of msg.item.content) {
                            if (content.type === "input_audio") {
                                if (content.transcript) {
                                    console.log("🎙️ Transcription found in conversation item:", content.transcript);
                                    ws.send(JSON.stringify({ type: "transcription", text: content.transcript }));
                                    handleQueryWithRAG(content.transcript, ws);
                                    pendingConversationItems.delete(msg.item.id);
                                } else {
                                    console.log("⏳ Waiting for transcription in item:", msg.item.id);
                                }
                            }
                        }
                    }
                }
            }
            
            // Handle when conversation item is done (transcription should be here now)
            if (msg.type === "conversation.item.done") {
                if (msg.item && msg.item.id) {
                    console.log("✅ Conversation item done, id:", msg.item.id, "checking for transcription...");
                    
                    // Update stored item
                    if (pendingConversationItems.has(msg.item.id)) {
                        pendingConversationItems.set(msg.item.id, msg.item);
                    }
                    
                    // Check content array
                    if (msg.item.content && Array.isArray(msg.item.content)) {
                        for (const content of msg.item.content) {
                            if (content.type === "input_audio") {
                                if (content.transcript) {
                                    console.log("🎙️ Transcription from item.done:", content.transcript);
                                    ws.send(JSON.stringify({ type: "transcription", text: content.transcript }));
                                    handleQueryWithRAG(content.transcript, ws);
                                    pendingConversationItems.delete(msg.item.id);
                                    return; // Found transcription, done
                                } else {
                                    console.log("⚠️ Input audio content found but transcript is still null");
                                    console.log("🔍 Full content:", JSON.stringify(content, null, 2));
                                }
                            }
                        }
                    }
                    
                    // Also check if transcript is at item level
                    if (msg.item.transcript) {
                        console.log("🎙️ Transcription at item level:", msg.item.transcript);
                        ws.send(JSON.stringify({ type: "transcription", text: msg.item.transcript }));
                        handleQueryWithRAG(msg.item.transcript, ws);
                        pendingConversationItems.delete(msg.item.id);
                    }
                    
                    // If still no transcript, log full item for debugging
                    if (!msg.item.transcript && (!msg.item.content || !msg.item.content.some(c => c.transcript))) {
                        console.log("🔍 Full item structure (no transcript found):", JSON.stringify(msg.item, null, 2));
                    }
                }
            }
            
            // Handle transcription completion event (might come separately)
            if (msg.type === "conversation.item.input_audio_buffer.transcription.completed") {
                if (msg.transcript) {
                    console.log("🎙️ Transcription completed event:", msg.transcript);
                    ws.send(JSON.stringify({ type: "transcription", text: msg.transcript }));
                    handleQueryWithRAG(msg.transcript, ws);
                }
            }
            
            // Handle conversation item transcription events (new format)
            if (msg.type === "conversation.item.input_audio_transcription.delta" && msg.delta) {
                console.log("🎙️ Transcription delta:", msg.delta);
                // Accumulate transcription deltas if needed
            }
            if (msg.type === "conversation.item.input_audio_transcription.done" && msg.transcript) {
                console.log("🎙️ Transcription complete (conversation.item):", msg.transcript);
                ws.send(JSON.stringify({ type: "transcription", text: msg.transcript }));
                handleQueryWithRAG(msg.transcript, ws);
            }
            
            // Also check for any transcription events
            if (msg.type && msg.type.includes("transcription") && msg.transcript) {
                console.log(`🎙️ Transcription from ${msg.type}:`, msg.transcript);
                ws.send(JSON.stringify({ type: "transcription", text: msg.transcript }));
                handleQueryWithRAG(msg.transcript, ws);
            }
            
            // Handle text responses (for display)
            // Skip if we already sent a DB answer (to avoid duplicates)
            // Only forward text if user is NOT speaking (interruption handling)
            if (msg.type === "response.output_text.delta" && msg.text && !dbAnswerSent) {
                if (!isUserSpeaking) {
                    ws.send(JSON.stringify({ type: "text_delta", text: msg.text }));
                } else {
                    console.log("🔇 Skipping text delta - user is speaking (interruption)");
                }
            }
            if (msg.type === "response.output_text" && msg.text && !dbAnswerSent) {
                if (!isUserSpeaking) {
                    ws.send(JSON.stringify({ type: "text_complete", text: msg.text }));
                    
                } else {
                    console.log("🔇 Skipping text complete - user is speaking (interruption)");
                }
            }
            
            // Handle response content parts (text content)
            if (msg.type === "response.content_part.added") {
                if (msg.part) {
                    if (msg.part.type === "text" && msg.part.text && !dbAnswerSent) {
                        // Only forward if user is NOT speaking (interruption handling)
                        if (!isUserSpeaking) {
                            console.log("📝 Response text part:", msg.part.text.substring(0, 100) + "...");
                            ws.send(JSON.stringify({ type: "text_delta", text: msg.part.text }));
                        } else {
                            console.log("🔇 Skipping text part - user is speaking (interruption)");
                        }
                    }
                }
            }
            
            if (msg.type === "response.content_part.done") {
                if (msg.part) {
                    if (msg.part.type === "text" && msg.part.text && !dbAnswerSent) {
                        // Only forward if user is NOT speaking (interruption handling)
                        if (!isUserSpeaking) {
                            console.log("✅ Response text complete:", msg.part.text.substring(0, 100) + "...");
                            ws.send(JSON.stringify({ type: "text_complete", text: msg.part.text }));
                            
                        } else {
                            console.log("🔇 Skipping text complete - user is speaking (interruption)");
                        }
                    }
                }
            }
            
            // Handle audio chunks (TTS) - forward to browser
            if (msg.type === "response.audio_transcript.delta" && msg.delta) {
                // Transcript of what's being spoken
                ws.send(JSON.stringify({ type: "audio_transcript_delta", delta: msg.delta }));
            }
            if (msg.type === "response.audio_transcript.done" && msg.transcript) {
                ws.send(JSON.stringify({ type: "audio_transcript_done", transcript: msg.transcript }));
            }
            
            // Forward audio chunks for playback
            if (msg.type === "response.audio.delta" && msg.delta) {
                // Base64 encoded PCM16 audio at 24kHz
                // Only forward if user is NOT speaking (interruption handling)
                // We don't check isAISpeaking because if we're receiving audio chunks, AI is speaking
                if (!isUserSpeaking) {
                    ws.send(JSON.stringify({ type: "audio_chunk", audio: msg.delta }));
                } else {
                    // User is speaking, skip this audio chunk (interruption)
                    console.log("🔇 Skipping AI audio chunk - user is speaking (interruption)");
                }
            }
            
            // Handle response output audio (TTS chunks)
            if (msg.type === "response.output_audio.delta" && msg.delta) {
                // Forward audio chunk to browser
                // Only forward if user is NOT speaking (interruption handling)
                // We don't check isAISpeaking because if we're receiving audio chunks, AI is speaking
                if (!isUserSpeaking) {
                    ws.send(JSON.stringify({ type: "audio_chunk", audio: msg.delta }));
                } else {
                    // User is speaking, skip this audio chunk (interruption)
                    console.log("🔇 Skipping AI audio chunk - user is speaking (interruption)");
                }
            }
            
            if (msg.type === "response.output_audio.done") {
                console.log("🔊 Audio output complete");
            }
            
            // Handle audio transcript (what AI is saying)
            if (msg.type === "response.output_audio_transcript.done" && msg.transcript) {
                console.log("🔊 AI said:", msg.transcript);
            }
            
            // Log response events for debugging
            if (msg.type === "response.created") {
                console.log("✅ Response created, waiting for audio/text...");
                // Track response ID for potential cancellation
                if (msg.response && msg.response.id) {
                    currentResponseId = msg.response.id;
                    isAISpeaking = true; // AI will start speaking soon
                    console.log(`📌 Tracking response ID: ${currentResponseId}`);
                }
            }
            if (msg.type === "response.done") {
                console.log("✅ Response complete");
                // Reset flag for next response
                responseCreatedByUs = false;
                isAISpeaking = false; // AI finished speaking
                currentResponseId = null;
            }
            
            // Handle response cancellation confirmation
            if (msg.type === "response.cancelled" || (msg.type === "response.done" && msg.response && msg.response.status === "cancelled")) {
                console.log("🛑 Response was cancelled");
                isAISpeaking = false;
                currentResponseId = null;
            }
            
            // Handle session events
            if (msg.type === "session.created") {
                console.log("✅ Session created - VAD enabled by default");
                sessionReady = true;
                
                // Notify browser that session is ready
                try {
                    ws.send(JSON.stringify({ type: "session_ready" }));
                    console.log("📤 Notified browser: session ready");
                } catch (err) {
                    console.warn("⚠️ Could not notify browser of session ready:", err.message);
                }
                
                // Add system message for English responses immediately
                setTimeout(() => {
                    if (openaiWSReady && openaiWS) {
                        try {
                            sendToOpenAI({
                                type: "conversation.item.create",
                                item: {
                                    type: "message",
                                    role: "system",
                                    content: [
                                        {
                                            type: "input_text",
                                            text: "You are a helpful AI assistant. You MUST always respond in English only. Never respond in Spanish, Indonesian, or any other language. Only English. This is critical."
                                        }
                                    ]
                                }
                            });
                            console.log("📤 Added system message for English responses");
                        } catch (err) {
                            console.warn("⚠️ Could not add system message:", err.message);
                        }
                    }
                }, 300);
            }
            if (msg.type === "session.updated") {
                console.log("✅ Session updated successfully");
            }
            
            // Handle session update errors gracefully
            if (msg.type === "error" && msg.error && msg.error.param && msg.error.param.includes("session")) {
                console.warn("⚠️ Session update error (non-critical):", msg.error.message);
                // Still mark session as ready - defaults might work
                if (!sessionReady) {
                    console.log("✅ Marking session as ready despite update error");
                    sessionReady = true;
                    // Notify browser that session is ready
                    try {
                        ws.send(JSON.stringify({ type: "session_ready" }));
                        console.log("📤 Notified browser: session ready (after error)");
                    } catch (err) {
                        console.warn("⚠️ Could not notify browser of session ready:", err.message);
                    }
                }
            }
            // Don't try to update session - use defaults and configure per response
            if (msg.type === "error") {
                console.error("❌ OpenAI error:", JSON.stringify(msg.error, null, 2));
                // Log more details about audio buffer errors
                if (msg.error && msg.error.message && msg.error.message.includes("audio buffer")) {
                    console.error("🔍 Audio buffer error details:", {
                        code: msg.error.code,
                        message: msg.error.message,
                        param: msg.error.param
                    });
                }
                ws.send(JSON.stringify({ type: "error", error: msg.error }));
            }
            
            // Log any warnings or info messages
            if (msg.type === "input_audio_buffer.speech_started") {
                console.log("🎤 OpenAI detected speech started");
                audioBufferCommitted = false; // Reset flag when new speech starts
                
                // INTERRUPTION HANDLING: User started speaking - IMMEDIATELY cancel AI response
                if (isAISpeaking) {
                    console.log("🛑 User speech detected by OpenAI - INTERRUPTING AI response IMMEDIATELY");
                    isUserSpeaking = true; // Mark user as speaking (interruption)
                    console.log("🔄 Set isUserSpeaking = true (interruption detected)");
                    
                    // IMMEDIATELY cancel the current OpenAI response if we have a response ID
                    if (currentResponseId && openaiWSReady && openaiWS && sessionReady) {
                        try {
                            sendToOpenAI({
                                type: "response.cancel",
                                response_id: currentResponseId
                            });
                            console.log(`✅ IMMEDIATELY cancelled OpenAI response: ${currentResponseId}`);
                            // Reset response tracking
                            currentResponseId = null;
                            isAISpeaking = false;
                        } catch (err) {
                            console.error("❌ Error cancelling response:", err);
                        }
                    } else if (isAISpeaking) {
                        // AI is speaking but no response ID yet - still mark interruption
                        console.log("⚠️ AI is speaking but no response ID to cancel - marking as interrupted");
                        isAISpeaking = false; // Mark as not speaking since user interrupted
                    }
                    
                    // Notify browser to IMMEDIATELY stop audio playback, clear response, and focus on new question
                    ws.send(JSON.stringify({ 
                        type: "interruption",
                        message: "User started speaking - stopping AI and focusing on new question"
                    }));
                } else {
                    // Normal case: user started speaking, AI is not speaking
                    isUserSpeaking = true;
                    console.log("🎤 User speech detected (isUserSpeaking = true)");
                }
            }
            if (msg.type === "input_audio_buffer.speech_stopped") {
                console.log("🛑 OpenAI detected speech stopped - VAD will auto-commit");
                audioBufferCommitted = true; // Mark that buffer will be auto-committed
            }
            
            // Handle when buffer is actually committed (by VAD or manually)
            if (msg.type === "input_audio_buffer.committed") {
                console.log("✅ Audio buffer committed (by VAD or manual)");
                audioBufferCommitted = true;
                // Reset response flag when new audio is committed
                responseCreatedByUs = false;
                
                // INTERRUPTION HANDLING: User finished speaking - ALWAYS reset this flag
                isUserSpeaking = false;
                console.log("✅ User finished speaking - AI can now respond (isUserSpeaking reset to false)");
                
                // Add English instruction BEFORE response is auto-created
                // This ensures the response will be in English
                if (openaiWSReady && openaiWS && sessionReady && !dbAnswerSent) {
                    setTimeout(() => {
                        try {
                            sendToOpenAI({
                                type: "conversation.item.create",
                                item: {
                                    type: "message",
                                    role: "system",
                                    content: [
                                        {
                                            type: "input_text",
                                            text: "CRITICAL: You MUST respond in English only. Never Spanish, Indonesian, or any other language. Only English."
                                        }
                                    ]
                                }
                            });
                            console.log("📤 Added English instruction before auto-response");
                        } catch (err) {
                            console.warn("⚠️ Could not add English instruction:", err.message);
                        }
                    }, 100);
                }
            }
        };

        openaiWS.onclose = (event) => {
            console.log("⚠️ OpenAI WS closed", event.code, event.reason);
            openaiWSReady = false;
            sessionReady = false;
            openaiWS = null;
            
            // Notify browser that session is no longer ready
            try {
                ws.send(JSON.stringify({ type: "session_not_ready" }));
            } catch (err) {
                // Browser might have disconnected
            }
            
            // Attempt to reconnect to OpenAI
            console.log("🔄 Attempting to reconnect to OpenAI in 2 seconds...");
            setTimeout(() => {
                if (ws && ws.readyState === 1) { // Only reconnect if browser is still connected
                    initOpenAIWS();
                }
            }, 2000);
        };

        openaiWS.onerror = (err) => console.error("❌ OpenAI WS error", err);
    }

    initOpenAIWS();

    function sendToOpenAI(msg) {
        const strMsg = JSON.stringify(msg);
        if (openaiWSReady && openaiWS) {
            try {
                openaiWS.send(strMsg);
                // Log audio chunks being sent (first few only)
                if (msg.type === "input_audio_buffer.append") {
                    if (!sendToOpenAI.audioChunkSent) sendToOpenAI.audioChunkSent = 0;
                    sendToOpenAI.audioChunkSent++;
                    if (sendToOpenAI.audioChunkSent <= 3) {
                        console.log(`📤 Sent audio chunk ${sendToOpenAI.audioChunkSent} to OpenAI`);
                    }
                }
            } catch (err) {
                console.error("❌ Error sending to OpenAI:", err);
                messageQueue.push(strMsg);
            }
        } else {
            messageQueue.push(strMsg);
            if (msg.type === "input_audio_buffer.append") {
                console.warn("⚠️ OpenAI not ready, queuing audio chunk (queue size:", messageQueue.length, ")");
            }
        }
    }
    sendToOpenAI.audioChunkSent = 0; // Initialize counter

    /**
     * Check RAG database first, then use OpenAI if not found
     */
    async function handleQueryWithRAG(query, browserWS) {
        try {
            // First, check RAG database
            console.log("🔍 Checking database for answer...");
            const ragScriptPath = path.join(__dirname, "rag_helper.py");
            const pythonCmd = process.platform === "win32" ? "python" : "python3";
            
            // Escape query for shell (handle special characters)
            const escapedQuery = JSON.stringify(query);
            
            try {
                const { stdout, stderr } = await execAsync(
                    `${pythonCmd} "${ragScriptPath}" ${escapedQuery}`
                );
                
                if (stderr && !stderr.includes("WARNING")) {
                    console.warn("⚠️ RAG script warning:", stderr);
                }
                
                const ragResult = JSON.parse(stdout.trim());
                
                if (ragResult.found && ragResult.answer) {
                    // Answer found in database!
                    console.log("✅ Answer found in database!");
                    console.log(`📊 Similarity: ${((ragResult.similarity || 0) * 100).toFixed(1)}%`);
                    console.log(`💬 Answer: ${ragResult.answer.substring(0, 100)}${ragResult.answer.length > 100 ? "..." : ""}`);
                    
                    dbAnswerSent = true; // Mark that we're sending DB answer
                    
                    // Send answer directly to browser
                    browserWS.send(JSON.stringify({
                        type: "text_complete",
                        text: ragResult.answer,
                        source: "database"
                    }));
                    
                    // Use OpenAI Realtime API to convert the answer to speech
                    // Create a response that will speak the database answer
                    if (openaiWSReady && openaiWS && sessionReady) {
                        console.log("🔊 Converting DB answer to speech...");
                        sendToOpenAI({
                            type: "response.create",
                            response: {
                                modalities: ["text", "audio"]
                            }
                        });
                        // The response will be generated from the conversation context
                        // We've already sent the answer to the browser, OpenAI will speak it
                    }
                    
                    // Reset flag after a delay
                    setTimeout(() => { dbAnswerSent = false; }, 5000);
                    return;
                } else {
                    console.log("❌ Not found in database (or similarity too low)");
                }
            } catch (ragError) {
                console.warn("⚠️ RAG check failed, using OpenAI:", ragError.message);
                // Continue to OpenAI fallback
            }
            
            // Not found in DB or RAG check failed - use OpenAI
            console.log("🤖 Using OpenAI to generate answer (not found in database)");
            if (openaiWSReady && openaiWS && sessionReady) {
                // Add English instruction as user message before response
                // This ensures the model sees the English requirement
                sendToOpenAI({
                    type: "conversation.item.create",
                    item: {
                        type: "message",
                        role: "user",
                        content: [
                            {
                                type: "input_text",
                                text: `Please respond in English only. ${query}`
                            }
                        ]
                    }
                });
                // Also add system reminder
                sendToOpenAI({
                    type: "conversation.item.create",
                    item: {
                        type: "message",
                        role: "system",
                        content: [
                            {
                                type: "input_text",
                                text: "CRITICAL: Respond in English only. Never Spanish, Indonesian, or any other language."
                            }
                        ]
                    }
                });
                // Delay to ensure items are processed
                setTimeout(() => {
                    sendToOpenAI({
                        type: "response.create",
                        response: {
                            modalities: ["text", "audio"]
                        }
                    });
                }, 300);
            }
            
        } catch (error) {
            console.error("❌ Error in handleQueryWithRAG:", error);
            // Fallback to OpenAI on any error
            if (openaiWSReady && openaiWS && sessionReady) {
                sendToOpenAI({
                    type: "conversation.item.create",
                    item: {
                        type: "message",
                        role: "user",
                        content: [
                            {
                                type: "input_text",
                                text: `Please respond in English only. ${query}`
                            }
                        ]
                    }
                });
                sendToOpenAI({
                    type: "response.create",
                    response: {
                        modalities: ["text", "audio"]
                    }
                });
            }
        }
    }

    ws.on("message", async (message) => {
        try {
            const data = JSON.parse(message);
            
            // Handle audio input (STT)
            if (data.type === "audio") {
                // Log first few chunks to confirm audio is being received
                audioChunkCount++;
                if (audioChunkCount <= 5 || audioChunkCount % 100 === 0) {
                    console.log(`🎤 Received audio chunk ${audioChunkCount} from browser (OpenAI ready: ${openaiWSReady}, Session ready: ${sessionReady})`);
                }
                
                // INTERRUPTION HANDLING: If this is the first chunk and AI is speaking, cancel AI response IMMEDIATELY
                if (audioChunkCount === 1 && isAISpeaking) {
                    console.log("🛑 User started speaking - INTERRUPTING AI response IMMEDIATELY");
                    isUserSpeaking = true;
                    
                    // IMMEDIATELY cancel the current OpenAI response if we have a response ID
                    if (currentResponseId && openaiWSReady && openaiWS && sessionReady) {
                        try {
                            sendToOpenAI({
                                type: "response.cancel",
                                response_id: currentResponseId
                            });
                            console.log(`✅ IMMEDIATELY cancelled OpenAI response: ${currentResponseId}`);
                            // Reset response tracking
                            currentResponseId = null;
                            isAISpeaking = false;
                        } catch (err) {
                            console.error("❌ Error cancelling response:", err);
                        }
                    } else if (isAISpeaking) {
                        // AI is speaking but no response ID yet - still mark interruption
                        console.log("⚠️ AI is speaking but no response ID to cancel - marking as interrupted");
                        isAISpeaking = false; // Mark as not speaking since user interrupted
                    }
                    
                    // Notify browser to IMMEDIATELY stop audio playback, clear response, and focus on new question
                    ws.send(JSON.stringify({ 
                        type: "interruption",
                        message: "User started speaking - stopping AI and focusing on new question"
                    }));
                } else if (audioChunkCount === 1) {
                    // First chunk but AI not speaking - just mark user as speaking
                    isUserSpeaking = true;
                    console.log("🎤 User started speaking");
                }
                
                // Only send audio if session is ready
                if (sessionReady && openaiWSReady) {
                    sendToOpenAI({ type: "input_audio_buffer.append", audio: data.audio });
                } else {
                    // Queue if not ready
                    if (!sessionReady) {
                        console.warn(`⚠️ Session not ready yet, queuing audio chunk ${audioChunkCount}`);
                    }
                    messageQueue.push(JSON.stringify({ type: "input_audio_buffer.append", audio: data.audio }));
                }
            }
            
            // Handle input audio buffer commit (when user stops speaking)
            if (data.type === "input_audio_buffer.commit") {
                console.log("🎤 User finished speaking, checking if commit needed...");
                console.log(`📊 Total audio chunks received: ${audioChunkCount}`);
                
                // INTERRUPTION HANDLING: Reset user speaking flag
                isUserSpeaking = false;
                console.log("✅ User stopped speaking - AI can now respond");
                
                // Reset counter for next recording
                const chunksToCommit = audioChunkCount;
                audioChunkCount = 0;
                
                // Check if buffer was already committed by VAD
                if (audioBufferCommitted) {
                    console.log("✅ Buffer already committed by VAD, skipping manual commit");
                    audioBufferCommitted = false; // Reset for next recording
                    return; // Don't send manual commit
                }
                
                // Add a delay to ensure all pending chunks are processed by OpenAI
                // OpenAI needs time to process the chunks we've sent
                // Reduced delay for faster response time (from 1000ms to 200ms)
                setTimeout(() => {
                    if (openaiWSReady && openaiWS && sessionReady) {
                        // Double-check buffer wasn't committed by VAD in the meantime
                        if (audioBufferCommitted) {
                            console.log("✅ Buffer was committed by VAD during wait, skipping manual commit");
                            audioBufferCommitted = false;
                            return;
                        }
                        
                        console.log(`✅ Sending manual commit to OpenAI (${chunksToCommit} chunks, ${sendToOpenAI.audioChunkSent} sent)...`);
                        console.log("📤 This should trigger transcription if VAD is disabled");
                        sendToOpenAI({
                            type: "input_audio_buffer.commit"
                        });
                        // Reset counter after commit
                        sendToOpenAI.audioChunkSent = 0;
                    } else {
                        const reason = !openaiWSReady ? "OpenAI WS not ready" : !sessionReady ? "Session not ready" : "Unknown";
                        console.warn(`⚠️ ${reason}, cannot commit`);
                        ws.send(JSON.stringify({ 
                            type: "error", 
                            error: { message: reason } 
                        }));
                    }
                }, 200); // Wait 200ms for chunks to be processed (reduced from 1000ms for faster response)
            }
            
            // Handle text query - check RAG first, then OpenAI
            if (data.query) {
                console.log("📤 Processing query:", data.query.substring(0, 50) + "...");
                handleQueryWithRAG(data.query, ws);
            }
            
            // Handle browser transcription (fallback when OpenAI doesn't provide it)
            if (data.type === "browser_transcription" && data.text) {
                console.log("🎙️ Browser transcription received (fallback):", data.text);
                ws.send(JSON.stringify({ type: "transcription", text: data.text }));
                // Check RAG with browser transcription
                handleQueryWithRAG(data.text, ws);
            }
            
            
            // Note: If no transcription is available (neither OpenAI nor browser),
            // the response will still be generated by OpenAI, but RAG check will be skipped
            // This is a limitation when transcription is not available
            
            
            // Handle session configuration
            if (data.type === "session.update") {
                sendToOpenAI({
                    type: "session.update",
                    session: data.session
                });
            }
        } catch (err) {
            console.error("Error parsing message:", err);
        }
    });

    ws.on("close", () => {
        console.log("Browser WS closed");
        if (openaiWS) openaiWS.close();
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`API Server running at http://localhost:${PORT}`));