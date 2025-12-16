// ========================================
// Speech-to-Text (STT) Module
// File: web/stt.js
// ========================================

let audioContext = null;
let workletNode = null;
let micStream = null;
let isListening = false;
let currentSource = null;
let recordingStartTime = null;
let audioChunkCount = 0;
let recognition = null; // For browser Speech Recognition API (fallback)
let audioChunkQueue = []; // Queue for audio chunks when WebSocket is not ready
let maxQueueSize = 1000; // Maximum number of chunks to queue
let wsGetter = null; // Function to get current WebSocket instance

/**
 * Start STT with audio capture and send to WebSocket
 * @param {WebSocket|Function} wsOrGetter - WebSocket connection or function that returns current WebSocket
 * @param {Function} onTranscript - Callback when transcription is received
 * @param {Function} onStop - Callback when STT stops
 */
export async function startSTT(wsOrGetter, onTranscript, onStop) {
    // Store WebSocket getter function
    if (typeof wsOrGetter === 'function') {
        wsGetter = wsOrGetter;
    } else {
        // Legacy support: if WebSocket is passed directly, create a getter
        wsGetter = () => wsOrGetter;
    }
    if (isListening) return;
    isListening = true;
    recordingStartTime = Date.now();
    audioChunkCount = 0;

    try {
        micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        console.log("✅ Mic granted - start speaking...");
    } catch (err) {
        alert("Mic permission denied. Please allow microphone access.");
        console.error(err);
        isListening = false;
        if (onStop) onStop();
        return;
    }
    
    // Also start browser Speech Recognition as fallback for transcription
    // This will give us the text even if OpenAI doesn't provide it
    if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
        const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        recognition = new SpeechRecognition();
        recognition.continuous = true;
        recognition.interimResults = true; // Get interim results
        recognition.lang = 'en-US';
        
        let finalTranscript = '';
        let interimTranscript = '';
        
        recognition.onresult = (event) => {
            interimTranscript = '';
            for (let i = event.resultIndex; i < event.results.length; i++) {
                const transcript = event.results[i][0].transcript;
                if (event.results[i].isFinal) {
                    finalTranscript += transcript + ' ';
                } else {
                    interimTranscript += transcript;
                }
            }
            
            // Send interim results for immediate feedback
            const ws = wsGetter ? wsGetter() : null;
            if (interimTranscript && ws && ws.readyState === WebSocket.OPEN) {
                // Don't send interim, wait for final
            }
        };
        
        recognition.onend = () => {
            if (finalTranscript.trim()) {
                console.log("🎙️ Browser transcription (fallback):", finalTranscript.trim());
                // Send transcription to server for RAG check
                const ws = wsGetter ? wsGetter() : null;
                if (ws && ws.readyState === WebSocket.OPEN) {
                    ws.send(JSON.stringify({ 
                        type: "browser_transcription", 
                        text: finalTranscript.trim() 
                    }));
                }
                finalTranscript = '';
            }
            // Don't auto-restart - we'll restart manually when needed
        };
        
        recognition.onerror = (event) => {
            // Network error is common - speech recognition needs internet
            if (event.error === 'network') {
                console.warn("⚠️ Browser speech recognition needs internet connection");
                // Don't restart on network error
            } else {
                console.warn("⚠️ Browser speech recognition error:", event.error);
                // Try to restart on other errors if still listening
                if (isListening && event.error !== 'aborted' && event.error !== 'no-speech') {
                    setTimeout(() => {
                        if (isListening && recognition) {
                            try {
                                recognition.start();
                            } catch (err) {
                                // Ignore restart errors
                            }
                        }
                    }, 1000);
                }
            }
        };
        
        try {
            recognition.start();
            console.log("✅ Browser Speech Recognition started (fallback)");
        } catch (err) {
            console.warn("⚠️ Could not start browser speech recognition:", err.message);
            recognition = null;
        }
    } else {
        console.warn("⚠️ Browser Speech Recognition API not available");
    }

    if (!audioContext) {
        audioContext = new AudioContext({ sampleRate: 16000 });
        if (audioContext.state === "suspended") {
            await audioContext.resume();
        }
    }

    if (!workletNode) {
        try {
            await audioContext.audioWorklet.addModule("./pcm-worklet.js");
            workletNode = new AudioWorkletNode(audioContext, "pcm-worklet");
            console.log("✅ PCM worklet loaded");
        } catch (err) {
            console.error("❌ Failed to load worklet", err);
            isListening = false;
            if (onStop) onStop();
            return;
        }
    }

    // Connect microphone to worklet
    if (currentSource) {
        currentSource.disconnect();
    }
    currentSource = audioContext.createMediaStreamSource(micStream);
    currentSource.connect(workletNode);

    // Send audio chunks to server via WebSocket
    workletNode.port.onmessage = (event) => {
        audioChunkCount++;
        
        const pcm16 = new Uint8Array(event.data);
        let binary = "";
        for (let i = 0; i < pcm16.length; i++) {
            binary += String.fromCharCode(pcm16[i]);
        }

        const audioData = {
            type: "audio",
            audio: btoa(binary),
            timestamp: Date.now()
        };

        // Get current WebSocket instance
        const ws = wsGetter ? wsGetter() : null;

        // Check if WebSocket is ready
        if (!ws || ws.readyState !== WebSocket.OPEN) {
            // Queue the chunk if we have space
            if (audioChunkQueue.length < maxQueueSize) {
                audioChunkQueue.push(audioData);
                if (audioChunkCount <= 3 || audioChunkCount % 100 === 0) {
                    console.warn(`⚠️ WebSocket not ready, queuing audio chunk ${audioChunkCount} (queue: ${audioChunkQueue.length})`);
                }
            } else {
                // Queue is full, drop oldest chunks
                audioChunkQueue.shift();
                audioChunkQueue.push(audioData);
                if (audioChunkCount % 100 === 0) {
                    console.warn(`⚠️ Queue full, dropping old chunks (queue: ${audioChunkQueue.length})`);
                }
            }
            return;
        }

        // WebSocket is ready - send queued chunks first if any
        if (audioChunkQueue.length > 0) {
            const queuedCount = audioChunkQueue.length;
            console.log(`📤 Sending ${queuedCount} queued audio chunks...`);
            while (audioChunkQueue.length > 0 && ws && ws.readyState === WebSocket.OPEN) {
                try {
                    ws.send(JSON.stringify(audioChunkQueue.shift()));
                } catch (err) {
                    console.error("❌ Error sending queued chunk:", err);
                    // Re-queue remaining chunks
                    break;
                }
            }
        }

        // Send current chunk
        try {
            ws.send(JSON.stringify(audioData));
            
            // Log first few chunks to confirm audio is being sent
            if (audioChunkCount <= 3) {
                console.log(`🎤 Audio chunk ${audioChunkCount} sent (${pcm16.length} bytes)`);
            }
        } catch (err) {
            console.error("❌ Error sending audio chunk:", err);
            // Queue it if send failed
            if (audioChunkQueue.length < maxQueueSize) {
                audioChunkQueue.push(audioData);
            }
        }
    };

    return () => stopSTT(onStop);
}

/**
 * Get recording duration in milliseconds
 */
export function getRecordingDuration() {
    if (!recordingStartTime) return 0;
    return Date.now() - recordingStartTime;
}

/**
 * Get number of audio chunks recorded
 */
export function getAudioChunkCount() {
    return audioChunkCount;
}

/**
 * Stop STT and clean up resources
 * @param {Function} onStop - Callback when stopped
 */
export function stopSTT(onStop) {
    if (!isListening) return;
    isListening = false;
    
    const duration = getRecordingDuration();
    recordingStartTime = null;

    // Stop browser speech recognition
    if (recognition) {
        try {
            recognition.stop();
            recognition.abort(); // Force stop
            recognition = null;
        } catch (err) {
            // Ignore errors when stopping
            recognition = null;
        }
    }

    if (micStream) {
        micStream.getTracks().forEach(track => track.stop());
        micStream = null;
    }

    if (currentSource) {
        currentSource.disconnect();
        currentSource = null;
    }

    if (workletNode) {
        workletNode.port.onmessage = null;
    }

    // Clear audio queue
    const queuedCount = audioChunkQueue.length;
    audioChunkQueue = [];

    if (onStop) onStop();
    console.log(`🛑 STT stopped (recorded ${(duration / 1000).toFixed(1)}s, ${audioChunkCount} chunks, ${queuedCount} queued)`);
    audioChunkCount = 0;
}

/**
 * Check if STT is currently listening
 */
export function isSTTListening() {
    return isListening;
}

/**
 * Try to flush queued audio chunks (called when WebSocket reconnects)
 */
export function flushAudioQueue() {
    if (!wsGetter || audioChunkQueue.length === 0) {
        return;
    }
    
    const ws = wsGetter();
    if (!ws || ws.readyState !== WebSocket.OPEN) {
        return;
    }
    
    const queuedCount = audioChunkQueue.length;
    if (queuedCount > 0) {
        console.log(`📤 Flushing ${queuedCount} queued audio chunks after reconnection...`);
        while (audioChunkQueue.length > 0 && ws && ws.readyState === WebSocket.OPEN) {
            try {
                ws.send(JSON.stringify(audioChunkQueue.shift()));
            } catch (err) {
                console.error("❌ Error flushing queued chunk:", err);
                break;
            }
        }
    }
}
