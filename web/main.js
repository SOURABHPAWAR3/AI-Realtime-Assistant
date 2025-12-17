// Import HeyGen SDK
import StreamingAvatar, { StreamingEvents, AvatarQuality } from '@heygen/streaming-avatar';

// DOM elements
const videoElement = document.getElementById("avatarVideo");
const textModeBtn = document.getElementById("textModeBtn");
const voiceModeBtn = document.getElementById("voiceModeBtn");
const textModeControls = document.getElementById("textModeControls");
const voiceModeControls = document.getElementById("voiceModeControls");
const voiceStatus = document.getElementById("voiceStatus");
const queryTextarea = document.getElementById("query");
const sendBtn = document.getElementById("sendBtn");
const statusEl = document.getElementById("status");
const transcriptEl = document.getElementById("transcript");
const responseEl = document.getElementById("response");

// State
let avatar = null;
let sessionData = null;
let currentMode = "text"; // "text" | "voice"

// Update status indicator
function updateStatus(message, type) {
    if (statusEl) {
        statusEl.innerText = message;
        statusEl.className = `status status-${type}`;
    }
}

// Fetch access token from server
async function fetchAccessToken() {
    try {
        const response = await fetch("/api/heygen/token");
        if (!response.ok) {
            const errorText = await response.text();
            console.error("Token fetch failed:", response.status, errorText);
            throw new Error(`Failed to fetch token: ${response.status} ${response.statusText}`);
        }
        const data = await response.json();
        console.log("Token response received:", { hasToken: !!data.token, tokenPreview: data.token ? data.token.substring(0, 50) + "..." : "none" });
        if (!data.token) {
            console.error("Token not found in response:", data);
            throw new Error("Token not found in response");
        }
        return data.token;
    } catch (error) {
        console.error("Error fetching access token:", error);
        throw error;
    }
}

// Initialize avatar session
async function initializeAvatarSession() {
    try {
        updateStatus("Connecting...", "info");
        const token = await fetchAccessToken();
        console.log("✅ Token received, initializing avatar...");
        
        avatar = new StreamingAvatar({ token });

        console.log("📤 Creating avatar session...");
        
        // Get avatar name from URL parameter or use configured default
        // You can access with ?avatarName=YOUR_AVATAR_ID
        const urlParams = new URLSearchParams(window.location.search);
        const avatarName = urlParams.get('avatarName') || 'Marianne_CasualLook_public';
        
        // Update the display
        const avatarIdDisplay = document.getElementById("currentAvatarId");
        if (avatarIdDisplay) {
            avatarIdDisplay.textContent = avatarName;
        }
        
        console.log("📤 Using avatar ID:", avatarName);
        console.log("✅ This is an Interactive Avatar ID - should work!");
        
        try {
            console.log("📤 Request parameters:", {
                quality: AvatarQuality.High,
                avatarName: avatarName,
                disableIdleTimeout: true,
                language: "en"
            });
            
            sessionData = await avatar.createStartAvatar({
                quality: AvatarQuality.High,
                avatarName: avatarName,
                disableIdleTimeout: true,
                language: "en",  // Use correct language code
            });
            console.log("✅ Avatar session created:", sessionData);
            console.log("⏳ Waiting for stream to be ready...");
            console.log("📡 LiveKit URL:", sessionData.url);
            
            // Set up a fallback check for the stream after a delay
            setTimeout(() => {
                if (avatar && avatar.mediaStream && videoElement && !videoElement.srcObject) {
                    console.log("🔄 Fallback: Setting stream from avatar.mediaStream");
                    // Ensure unmuted for audio
                    videoElement.muted = false;
                    videoElement.volume = 1.0;
                    videoElement.srcObject = avatar.mediaStream;
                    
                    // Enable audio tracks
                    const audioTracks = avatar.mediaStream.getAudioTracks();
                    audioTracks.forEach(track => {
                        track.enabled = true;
                        console.log("🔊 Enabled audio track:", track.label);
                    });
                    
                    videoElement.play().catch(console.error);
                    if (voiceModeBtn) voiceModeBtn.disabled = false;
                    updateStatus("Ready", "success");
                } else if (avatar && !avatar.mediaStream) {
                    console.log("⏳ Stream not ready yet, avatar.mediaStream:", avatar.mediaStream);
                }
            }, 2000); // Check after 2 seconds
        } catch (createError) {
            console.error("❌ Failed to create avatar session:", createError);
            console.error("❌ Error details:", {
                name: createError?.name,
                message: createError?.message,
                status: createError?.status,
                statusCode: createError?.statusCode,
                responseText: createError?.responseText,
                stack: createError?.stack
            });
            
            // Try to parse the error response text
            let apiErrorMessage = "";
            if (createError?.responseText) {
                try {
                    const errorData = JSON.parse(createError.responseText);
                    apiErrorMessage = errorData?.message || errorData?.error || errorData?.detail || JSON.stringify(errorData);
                    console.error("❌ API Error Response:", errorData);
                } catch (e) {
                    apiErrorMessage = createError.responseText.substring(0, 200);
                    console.error("❌ API Error Response (text):", apiErrorMessage);
                }
            }
            
            // Build comprehensive error message
            let errorMessage = createError?.message || "Failed to create avatar session";
            if (apiErrorMessage) {
                errorMessage = apiErrorMessage; // Use API error message as primary
                if (createError?.message && createError.message !== apiErrorMessage) {
                    errorMessage += `\n\n(Original: ${createError.message})`;
                }
            }
            if (createError?.status) {
                errorMessage = `[Status ${createError.status}] ${errorMessage}`;
            }
            
            // Add helpful suggestions
            if (createError?.status === 400) {
                errorMessage += `\n\n⚠️ Troubleshooting Steps:`;
                errorMessage += `\n1. Verify avatar ID "${avatarName}" exists in your HeyGen account`;
                errorMessage += `\n2. Check at https://labs.heygen.com/interactive-avatar`;
                errorMessage += `\n3. Make sure it's an Interactive Avatar (not a regular video avatar)`;
                errorMessage += `\n4. Verify your API key has access to this avatar`;
                errorMessage += `\n5. Try creating a new Interactive Avatar if this one doesn't work`;
            }
            
            throw new Error(errorMessage);
        }

        // Add voice chat event listeners
        avatar.on(StreamingEvents.USER_START, () => {
            if (voiceStatus) {
                voiceStatus.textContent = "Listening...";
            }
                updateStatus("Listening...", "listening");
        });

        avatar.on(StreamingEvents.USER_STOP, () => {
            if (voiceStatus) {
                voiceStatus.textContent = "Processing...";
            }
            updateStatus("Processing...", "info");
        });

        avatar.on(StreamingEvents.AVATAR_START_TALKING, () => {
            if (voiceStatus) {
                voiceStatus.textContent = "Avatar is speaking...";
            }
            updateStatus("Speaking...", "speaking");
        });

        avatar.on(StreamingEvents.AVATAR_STOP_TALKING, () => {
            if (voiceStatus) {
                voiceStatus.textContent = "Waiting for you to speak...";
            }
            updateStatus("Ready", "success");
        });

        // Handle stream ready event
        avatar.on(StreamingEvents.STREAM_READY, (event) => {
            console.log("🎉 STREAM_READY event fired!");
            handleStreamReady(event);
        });
        
        // Also listen for stream disconnected to help debug
        avatar.on(StreamingEvents.STREAM_DISCONNECTED, (reason) => {
            console.warn("⚠️ Stream disconnected:", reason);
            updateStatus("Disconnected", "error");
        });

        // Handle errors
        avatar.on(StreamingEvents.ERROR, (error) => {
            console.error("Avatar error:", error);
            updateStatus("Error", "error");
            if (responseEl) {
                responseEl.innerText = `Error: ${error.message || "Unknown error"}`;
            }
        });

        updateStatus("Initializing...", "info");
        } catch (error) {
            console.error("❌ Error initializing avatar:", error);
            console.error("Error details:", {
                name: error?.name,
                message: error?.message,
                status: error?.status,
                statusCode: error?.statusCode,
                response: error?.response,
                errorText: error?.errorText,
                stack: error?.stack
            });
            
            // Try to extract more detailed error information from APIError
            // APIError has: message, status, responseText properties
            let errorMessage = "Failed to initialize avatar";
            let errorDetails = "";
            
            if (error?.message) {
                errorMessage = error.message;
            }
            
            // Check for status code (APIError uses 'status' property)
            const statusCode = error?.status || error?.statusCode;
            if (statusCode) {
                errorMessage += ` (Status: ${statusCode})`;
            }
            
            // Check for error text or response (APIError uses 'responseText' property)
            const errorText = error?.responseText || error?.errorText || error?.response;
            console.log("🔍 Raw error text:", errorText);
            
            if (errorText) {
                try {
                    // Try to parse as JSON first
                    const errorData = typeof errorText === 'string' ? JSON.parse(errorText) : errorText;
                    console.log("🔍 Parsed error data:", errorData);
                    
                    if (errorData?.message) {
                        errorDetails = errorData.message;
                    } else if (errorData?.error) {
                        errorDetails = errorData.error;
                    } else if (errorData?.data?.message) {
                        errorDetails = errorData.data.message;
                    } else if (errorData?.detail) {
                        errorDetails = errorData.detail;
                    } else if (typeof errorText === 'string') {
                        errorDetails = errorText.substring(0, 300);
                    } else {
                        errorDetails = JSON.stringify(errorData).substring(0, 300);
                    }
                } catch (e) {
                    // If not JSON, use as plain text
                    if (typeof errorText === 'string') {
                        errorDetails = errorText.substring(0, 300);
                    } else {
                        errorDetails = String(errorText).substring(0, 300);
                    }
                }
            }
            
            // Build final error message
            let finalMessage = errorMessage;
            if (errorDetails) {
                finalMessage += `\n\nDetails: ${errorDetails}`;
            }
            
            // Add helpful note about avatar ID
            if (statusCode === 400) {
                finalMessage += `\n\n⚠️ IMPORTANT: "default" is not a valid avatar name.`;
                finalMessage += `\n\nTo fix this:`;
                finalMessage += `\n1. Go to https://labs.heygen.com/interactive-avatar`;
                finalMessage += `\n2. Select or create an avatar`;
                finalMessage += `\n3. Copy the avatar ID`;
                finalMessage += `\n4. Add ?avatarName=YOUR_AVATAR_ID to the URL`;
                finalMessage += `\n\nExample: http://localhost:8000/?avatarName=abc123xyz`;
            }
            
            updateStatus("Connection Error", "error");
            if (responseEl) {
                responseEl.innerText = finalMessage;
            }
        }
}

// Handle stream ready event
// The SDK emits the MediaStream directly as the event argument
function handleStreamReady(stream) {
    console.log("🎥 Stream ready event received, stream:", stream);
    
    // The event argument IS the MediaStream (based on SDK source code)
    // Also check avatar.mediaStream as fallback
    const mediaStream = stream || (avatar && avatar.mediaStream);
    
    if (mediaStream && videoElement) {
        console.log("✅ Setting video stream to video element");
        console.log("Stream tracks:", {
            video: mediaStream.getVideoTracks().length,
            audio: mediaStream.getAudioTracks().length
        });
        
        // Ensure video is unmuted for audio
        videoElement.muted = false;
        videoElement.volume = 1.0;
        
        // Check audio tracks
        const audioTracks = mediaStream.getAudioTracks();
        console.log("🔊 Audio tracks:", audioTracks.length);
        if (audioTracks.length > 0) {
            audioTracks.forEach((track, index) => {
                console.log(`🔊 Audio track ${index}:`, {
                    enabled: track.enabled,
                    muted: track.muted,
                    readyState: track.readyState,
                    label: track.label
                });
                // Ensure audio track is enabled
                track.enabled = true;
            });
        } else {
            console.warn("⚠️ No audio tracks found in stream!");
        }
        
        videoElement.srcObject = mediaStream;
        
        videoElement.onloadedmetadata = () => {
            console.log("✅ Video metadata loaded, playing...");
            // Ensure unmuted before playing
            videoElement.muted = false;
            videoElement.volume = 1.0;
            videoElement.play().catch(err => {
                console.error("Error playing video:", err);
            });
        };
        
        // Also try to play immediately (unmuted)
        videoElement.muted = false;
        videoElement.volume = 1.0;
        videoElement.play().catch(err => {
            console.log("Note: Video play may require user interaction:", err);
            // If autoplay fails, show a message to user
            if (err.name === 'NotAllowedError') {
                console.warn("⚠️ Browser blocked autoplay. User needs to interact with page first.");
                updateStatus("Click anywhere to enable audio", "info");
            }
        });
        
        // Enable voice mode button after stream is ready
        if (voiceModeBtn) {
            voiceModeBtn.disabled = false;
            console.log("✅ Voice mode button enabled");
        }
        
        updateStatus("Ready", "success");
        console.log("✅ Avatar stream is ready and playing!");
    } else {
        console.warn("⚠️ Stream ready but no stream found. Stream:", stream, "Avatar.mediaStream:", avatar?.mediaStream);
        // Try again after a short delay in case the stream isn't ready yet
        setTimeout(() => {
            if (avatar && avatar.mediaStream && videoElement) {
                console.log("🔄 Retrying stream setup with avatar.mediaStream...");
                videoElement.srcObject = avatar.mediaStream;
                videoElement.play().catch(console.error);
                if (voiceModeBtn) voiceModeBtn.disabled = false;
                updateStatus("Ready", "success");
            }
        }, 500);
    }
}

// Start voice chat
async function startVoiceChat() {
    if (!avatar) return;
    
    try {
        await avatar.startVoiceChat({
            useSilencePrompt: false
        });
        if (voiceStatus) {
            voiceStatus.textContent = "Waiting for you to speak...";
        }
    } catch (error) {
        console.error("Error starting voice chat:", error);
        if (voiceStatus) {
            voiceStatus.textContent = "Error starting voice chat";
        }
        updateStatus("Error", "error");
    }
}

// Switch between text and voice modes
async function switchMode(mode) {
    if (currentMode === mode) return;
    
    currentMode = mode;
    
    // Update mode indicator
    const modeIndicator = document.getElementById("currentMode");
    if (modeIndicator) {
        modeIndicator.textContent = mode === "text" ? "Text" : "Voice";
    }
    
    if (mode === "text") {
        if (textModeBtn) textModeBtn.classList.add("active");
        if (voiceModeBtn) voiceModeBtn.classList.remove("active");
        if (textModeControls) textModeControls.style.display = "block";
        if (voiceModeControls) voiceModeControls.style.display = "none";
        if (avatar) {
            try {
                await avatar.closeVoiceChat();
                console.log("✅ Voice chat closed");
            } catch (error) {
                console.error("Error closing voice chat:", error);
            }
        }
    } else {
        if (textModeBtn) textModeBtn.classList.remove("active");
        if (voiceModeBtn) voiceModeBtn.classList.add("active");
        if (textModeControls) textModeControls.style.display = "none";
        if (voiceModeControls) voiceModeControls.style.display = "block";
        if (avatar) {
            await startVoiceChat();
        }
    }
}

// Send text query (for text mode)
async function sendTextQuery() {
    const query = queryTextarea?.value.trim();
    if (!query) {
        alert("Please enter a question");
        return;
    }

    if (!avatar) {
        alert("Avatar not initialized yet. Please wait...");
        return;
    }

    try {
        if (transcriptEl) {
            transcriptEl.innerText = `🎙️ You said: ${query}`;
        }
        if (responseEl) {
            responseEl.innerText = "Thinking...";
        }
        updateStatus("Processing...", "info");

        // Send text to avatar using speak() method
        await avatar.speak({
            text: query
        });

        // Clear textarea
        if (queryTextarea) {
            queryTextarea.value = "";
        }
    } catch (error) {
        console.error("Error sending text query:", error);
        updateStatus("Error", "error");
        if (responseEl) {
            responseEl.innerText = `Error: ${error instanceof Error ? error.message : "Failed to send query"}`;
        }
    }
}

// Initialize on page load
document.addEventListener("DOMContentLoaded", async () => {
    // Add event listeners
    if (textModeBtn) {
        textModeBtn.addEventListener("click", () => switchMode("text"));
    }
    if (voiceModeBtn) {
        voiceModeBtn.addEventListener("click", () => switchMode("voice"));
    }
    if (sendBtn) {
        sendBtn.addEventListener("click", sendTextQuery);
    }
    if (queryTextarea) {
        queryTextarea.addEventListener("keypress", (e) => {
            if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                sendTextQuery();
            }
        });
    }
    
    // Enable audio on first user interaction (required by browser autoplay policies)
    const enableAudio = () => {
        if (videoElement) {
            videoElement.muted = false;
            videoElement.volume = 1.0;
            videoElement.play().catch(console.error);
            console.log("🔊 Audio enabled by user interaction");
        }
        // Remove listeners after first interaction
        document.removeEventListener("click", enableAudio);
        document.removeEventListener("keydown", enableAudio);
        document.removeEventListener("touchstart", enableAudio);
    };
    document.addEventListener("click", enableAudio);
    document.addEventListener("keydown", enableAudio);
    document.addEventListener("touchstart", enableAudio);

    // Initialize avatar
    await initializeAvatarSession();
});
