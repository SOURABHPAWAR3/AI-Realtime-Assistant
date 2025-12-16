import { startSTT, stopSTT, getRecordingDuration, getAudioChunkCount, flushAudioQueue } from './stt.js';
import { initTTS, handleAudioChunk, stopTTS, isTTSPlaying, resumeTTS, setAvatarSpeakingCallback } from './tts.js';
import { initAvatar, handleDIDOffer, initStaticAvatar, setAvatarSpeaking } from "./avatar.js";

// Connect TTS to avatar speaking animation
setAvatarSpeakingCallback(setAvatarSpeaking);

let ws;
let isListening = false;
let stopFunc;
let currentResponseText = "";
let reconnectAttempts = 0;
let reconnectTimer = null;
let maxReconnectAttempts = 10;
let reconnectDelay = 1000; // Start with 1 second
let sessionReady = false; // Track if OpenAI session is ready

// Initialize TTS on page load
initTTS();

// Connect WebSocket with reconnection logic
function connectWS() {
    // Clear any existing reconnection timer
    if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
    }

    // Don't reconnect if already connected or connecting
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        return;
    }

    try {
        ws = new WebSocket("ws://127.0.0.1:8000/ws/chat");

        ws.onopen = () => {
            console.log("✅ WebSocket connected");
            updateStatus("Connected", "success");
            reconnectAttempts = 0; // Reset reconnect attempts on successful connection
            reconnectDelay = 1000; // Reset delay
            sessionReady = false; // Reset session ready state

            // Try to flush any queued audio chunks
            setTimeout(() => {
                flushAudioQueue();
            }, 100);

            // Initialize Avatar
            initAvatar(ws);
        };

        ws.onmessage = (event) => {
        try {
            const data = JSON.parse(event.data);

            // Handle transcription (what user said)
            if (data.type === "transcription") {
                console.log("📝 Transcription received:", data.text);
                document.getElementById("transcript").innerText = "🎙️ You said: " + data.text;
                document.getElementById("response").innerText = "Thinking...";
                updateStatus("Processing...", "info");
            }

            // Handle text deltas (streaming text response)
            if (data.type === "text_delta") {
                currentResponseText += data.text;
                document.getElementById("response").innerText = currentResponseText;
            }

            // Handle complete text response
            if (data.type === "text_complete") {
                currentResponseText = data.text;
                const source = data.source || "openai";
                console.log(`✅ Response received (source: ${source}):`, data.text.substring(0, 100) + "...");
                document.getElementById("response").innerText = currentResponseText;
                updateStatus("Speaking...", "speaking");
                // Avatar speaking animation disabled
                // setAvatarSpeaking(true);
            }

            // Handle audio chunks (TTS)
            if (data.type === "audio_chunk") {
                handleAudioChunk(data.audio);
                if (!isTTSPlaying()) {
                    updateStatus("Speaking...", "speaking");
                    // Avatar speaking animation disabled
                    // setAvatarSpeaking(true);
                }
            }
            
            // Static avatar disabled for smooth conversation
            // if (data.type === "static_avatar_config") {
            //     console.log("🖼️ Using static avatar:", data.imageUrl);
            //     initStaticAvatar(data.imageUrl);
            // }

            // Handle interruption (user started speaking while AI was speaking)
            if (data.type === "interruption") {
                console.log("🛑 Interruption detected:", data.message);
                // IMMEDIATELY stop TTS playback and clear everything
                stopTTS();
                // Clear the current response text so new response can show immediately
                currentResponseText = "";
                document.getElementById("response").innerText = "Listening to your new question...";
                updateStatus("Listening...", "listening");
                console.log("✅ Stopped AI audio playback and cleared response - focusing on new question");
            }


            // Handle audio transcript (what AI is saying)
            if (data.type === "audio_transcript_delta") {
                // Optional: show what's being spoken
                // document.getElementById("transcript").innerText = "🔊 AI: " + data.delta;
            }

            // Handle session ready notification
            if (data.type === "session_ready") {
                console.log("✅ Session ready - can now send audio");
                sessionReady = true;
                updateStatus("Ready", "success");
                // Try to flush any queued audio chunks now that session is ready
                setTimeout(() => {
                    flushAudioQueue();
                }, 100);
            }

            // Handle session not ready notification
            if (data.type === "session_not_ready") {
                console.warn("⚠️ Session not ready - audio will be queued");
                sessionReady = false;
                updateStatus("Session Reconnecting...", "info");
            }

            // Handle errors
            if (data.type === "error") {
                const errorMsg = data.error?.message || data.error || "Unknown error";
                console.error("Server error:", errorMsg);
                // Only show non-session errors to user (session errors are handled server-side)
                if (data.error?.param !== "session.type") {
                    document.getElementById("response").innerText = "Error: " + errorMsg;
                    updateStatus("Error", "error");
                }
            }

            // Legacy support for old message format
            if (data.type === "assistant" && data.answer) {
                currentResponseText = data.answer;
                document.getElementById("response").innerText = data.answer;
            }

        } catch (err) {
            console.error("Error parsing WS message:", err);
        }
    };

    ws.onerror = (err) => {
        console.error("WebSocket error", err);
        updateStatus("Connection Error", "error");
    };

    ws.onclose = (event) => {
        console.warn("⚠️ WebSocket closed", event.code, event.reason);
        sessionReady = false; // Reset session ready state
        
        // Don't reconnect if it was a clean close or if we're manually closing
        if (event.code === 1000) {
            console.log("WebSocket closed cleanly");
            updateStatus("Disconnected", "error");
            return;
        }

        // Attempt to reconnect with exponential backoff
        if (reconnectAttempts < maxReconnectAttempts) {
            reconnectAttempts++;
            const delay = Math.min(reconnectDelay * Math.pow(2, reconnectAttempts - 1), 30000); // Max 30 seconds
            console.log(`🔄 Attempting to reconnect in ${delay}ms (attempt ${reconnectAttempts}/${maxReconnectAttempts})...`);
            updateStatus(`Reconnecting... (${reconnectAttempts}/${maxReconnectAttempts})`, "info");
            
            reconnectTimer = setTimeout(() => {
                connectWS();
            }, delay);
        } else {
            console.error("❌ Max reconnection attempts reached");
            updateStatus("Connection Failed", "error");
            document.getElementById("response").innerText = "Failed to connect. Please refresh the page.";
        }
    };
    } catch (err) {
        console.error("❌ Error creating WebSocket connection:", err);
        updateStatus("Connection Error", "error");
        // Attempt to reconnect after a delay
        if (reconnectAttempts < maxReconnectAttempts) {
            reconnectAttempts++;
            const delay = Math.min(reconnectDelay * Math.pow(2, reconnectAttempts - 1), 30000);
            reconnectTimer = setTimeout(() => {
                connectWS();
            }, delay);
        }
    }
}

// Function to manually reconnect (can be called from UI)
export function reconnectWebSocket() {
    reconnectAttempts = 0;
    reconnectDelay = 1000;
    if (ws) {
        ws.close();
    }
    connectWS();
}

// Check if WebSocket and session are ready
export function isReady() {
    return ws && ws.readyState === WebSocket.OPEN && sessionReady;
}

// Update status indicator
function updateStatus(message, type) {
    const statusEl = document.getElementById("status");
    if (statusEl) {
        statusEl.innerText = message;
        statusEl.className = `status status-${type}`;
    }
}

// Send query from textarea
function sendQuery() {
    const query = document.getElementById("query").value.trim();
    if (!query || !ws || ws.readyState !== WebSocket.OPEN) {
        alert("Please enter a query and ensure WebSocket is connected.");
        return;
    }

    // Reset response
    currentResponseText = "";
    document.getElementById("response").innerText = "Thinking...";
    document.getElementById("query").value = "";
    updateStatus("Processing...", "info");

    // Stop any current TTS
    stopTTS();

    // Send query
    ws.send(JSON.stringify({ query }));
}

// Toggle Start/Stop voice recognition
async function toggleVoice() {
    const voiceBtn = document.getElementById("voiceBtn");

    if (isListening) {
        // Check if enough audio has been recorded (at least 500ms)
        const duration = getRecordingDuration();
        const minDuration = 500; // Minimum 500ms of audio

        if (duration < minDuration) {
            const remaining = ((minDuration - duration) / 1000).toFixed(1);
            alert(`Please speak for at least ${remaining} more seconds. The system needs at least 0.5 seconds of audio to transcribe.`);
            updateStatus(`Speak longer (${remaining}s more)`, "info");
            return; // Don't stop yet
        }

        // Stop recording first, then commit after a short delay
        // This ensures all audio chunks are sent before committing
        stopFunc && stopFunc();
        isListening = false;
        voiceBtn.innerText = "🎤 Start Talking";
        updateStatus("Processing...", "info");

        // Wait a moment for all audio chunks to be sent, then commit
        // Reduced delay for faster response time
        setTimeout(() => {
            if (ws && ws.readyState === WebSocket.OPEN) {
                console.log(`📤 Committing audio buffer (${(duration / 1000).toFixed(1)}s of audio)...`);
                ws.send(JSON.stringify({ type: "input_audio_buffer.commit" }));
            }
        }, 100); // Wait 100ms for chunks to be sent (reduced from 300ms for faster response)

        return;
    }

    if (!ws || ws.readyState !== WebSocket.OPEN) {
        alert("WebSocket not connected yet. Please wait...");
        return;
    }

    isListening = true;
    voiceBtn.innerText = "🛑 Stop Talking";
    updateStatus("Listening...", "listening");

    stopFunc = await startSTT(
        () => ws, // Pass a getter function so STT always uses current WebSocket
        (text) => {
            // This callback is called when transcription is received
            // The transcription is already handled in ws.onmessage
            document.getElementById("transcript").innerText = "🎙️ You said: " + text;
        },
        () => {
            isListening = false;
            voiceBtn.innerText = "🎤 Start Talking";
            updateStatus("Ready", "success");
        }
    );
}

// Event listeners
document.addEventListener("DOMContentLoaded", () => {
    // Resume audio context on first user interaction
    const resumeAudioOnInteraction = () => {
        resumeTTS();
        document.removeEventListener("click", resumeAudioOnInteraction);
        document.removeEventListener("keydown", resumeAudioOnInteraction);
    };
    document.addEventListener("click", resumeAudioOnInteraction);
    document.addEventListener("keydown", resumeAudioOnInteraction);

    document.getElementById("sendBtn").addEventListener("click", (e) => {
        resumeTTS(); // Ensure audio context is active
        sendQuery();
    });
    document.getElementById("voiceBtn").addEventListener("click", (e) => {
        resumeTTS(); // Ensure audio context is active
        toggleVoice();
    });

    // Allow Enter key to send query
    document.getElementById("query").addEventListener("keypress", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            resumeTTS(); // Ensure audio context is active
            sendQuery();
        }
    });

    // Initialize WebSocket
    connectWS();
});