// ========================================
// REALTIME TTS (Server → Browser Audio)
// File: web/tts.js
// ========================================

let audioContext = null;
let audioQueue = [];
let isPlaying = false;
let currentSource = null;
let audioBufferQueue = [];
let setAvatarSpeaking = null; // Callback to control avatar speaking animation

/**
 * Set callback function to control avatar speaking animation
 * @param {Function} callback - Function to call with (isSpeaking: boolean)
 */
export function setAvatarSpeakingCallback(callback) {
    setAvatarSpeaking = callback;
}

/**
 * Initialize the audio context for TTS playback
 * Note: AudioContext requires user gesture to start (browser security)
 */
export function initTTS() {
    if (!audioContext) {
        audioContext = new AudioContext({ sampleRate: 24000 });
        console.log("🔊 TTS AudioContext initialized (may be suspended until user interaction)");
    }
    return audioContext;
}

/**
 * Resume audio context (must be called after user gesture)
 */
export async function resumeTTS() {
    if (audioContext && audioContext.state === "suspended") {
        try {
            await audioContext.resume();
            console.log("✅ TTS AudioContext resumed");
        } catch (error) {
            console.warn("⚠️ Could not resume AudioContext:", error);
        }
    }
}

/**
 * Handle incoming audio chunk from server
 * @param {string} base64Audio - Base64 encoded PCM16 audio data
 */
export async function handleAudioChunk(base64Audio) {
    if (!audioContext) {
        initTTS();
    }
    
    // Ensure audio context is running (requires user gesture)
    if (audioContext.state === "suspended") {
        try {
            await audioContext.resume();
        } catch (error) {
            console.warn("⚠️ AudioContext suspended - user interaction required");
            return; // Can't play audio until user interacts
        }
    }
    
    try {
        // Decode base64 to binary
        const binaryString = atob(base64Audio);
        const audioData = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
            audioData[i] = binaryString.charCodeAt(i);
        }
        
        // Queue the audio data
        audioBufferQueue.push(audioData);
        
        // Start playing if not already playing
        if (!isPlaying) {
            playAudioQueue();
        }
    } catch (error) {
        console.error("❌ Error handling audio chunk:", error);
    }
}

/**
 * Play queued audio chunks sequentially
 */
async function playAudioQueue() {
    if (isPlaying || audioBufferQueue.length === 0) {
        return;
    }
    
    isPlaying = true;
    
    while (audioBufferQueue.length > 0) {
        const audioData = audioBufferQueue.shift();
        
        try {
            // Convert PCM16 to AudioBuffer
            // OpenAI Realtime API sends PCM16 at 24kHz, mono
            const sampleRate = 24000;
            const numSamples = audioData.length / 2; // 2 bytes per sample (PCM16)
            const buffer = audioContext.createBuffer(1, numSamples, sampleRate);
            const channelData = buffer.getChannelData(0);
            
            // Convert PCM16 bytes to float32 samples (-1.0 to 1.0)
            const view = new DataView(audioData.buffer);
            for (let i = 0; i < numSamples; i++) {
                // Read Int16 (little-endian) and normalize to [-1, 1]
                const int16 = view.getInt16(i * 2, true);
                channelData[i] = int16 / 32768.0;
            }
            
            // Create and play audio source
            const source = audioContext.createBufferSource();
            source.buffer = buffer;
            source.connect(audioContext.destination);
            
            // Wait for this chunk to finish playing
            await new Promise((resolve) => {
                source.onended = resolve;
                source.start(0);
                currentSource = source;
            });
            
        } catch (error) {
            console.error("❌ Error playing audio chunk:", error);
        }
    }
    
    isPlaying = false;
    currentSource = null;
}

/**
 * Stop current audio playback and clear queue
 */
export function stopTTS() {
    if (currentSource) {
        try {
            currentSource.stop();
        } catch (e) {
            // Source may have already ended
        }
        currentSource = null;
    }
    audioBufferQueue = [];
    isPlaying = false;
    console.log("🛑 TTS stopped");
    
    // Notify avatar to stop speaking animation
    if (setAvatarSpeaking) {
        setAvatarSpeaking(false);
    }
}

/**
 * Check if TTS is currently playing
 */
export function isTTSPlaying() {
    return isPlaying;
}
