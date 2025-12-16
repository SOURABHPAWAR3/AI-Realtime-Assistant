// Use native fetch (available in Node.js 18+) or fallback to node-fetch
let fetch;
if (typeof globalThis.fetch === 'function') {
    fetch = globalThis.fetch;
    console.log("✅ Using native fetch");
} else {
    // Fallback for older Node.js versions
    fetch = require("node-fetch");
    console.log("✅ Using node-fetch");
}

const DID_API_KEY = process.env.DID_API_KEY;
const DID_AVATAR_IMAGE = process.env.DID_AVATAR_IMAGE;

const DID_BASE = "https://api.d-id.com";

/**
 * Get properly formatted D-ID API authorization header
 * D-ID expects: Authorization: Basic base64(email:api_key)
 */
function getDIDAuthHeader() {
    if (!DID_API_KEY) {
        return null;
    }
    
    // If already base64 encoded (starts with common base64 chars and is longer), use as is
    // Otherwise, assume it's in format "email:api_key" and needs encoding
    let authString = DID_API_KEY;
    
    // Check if it looks like it needs encoding (contains colon and not too long)
    if (DID_API_KEY.includes(':') && DID_API_KEY.length < 100) {
        // It's in format "email:api_key", encode it
        authString = Buffer.from(DID_API_KEY).toString('base64');
    } else if (!DID_API_KEY.startsWith('Basic ')) {
        // It's already base64 but missing "Basic " prefix
        authString = DID_API_KEY;
    }
    
    return `Basic ${authString}`;
}

/**
 * Create D-ID WebRTC stream
 */
async function createDIDStream() {
    if (!DID_API_KEY) {
        throw new Error("DID_API_KEY is not set in environment variables");
    }
    
    if (!DID_AVATAR_IMAGE) {
        throw new Error("DID_AVATAR_IMAGE is not set in environment variables");
    }
    
    console.log("📤 Creating D-ID stream with avatar:", DID_AVATAR_IMAGE);
    
    const authHeader = getDIDAuthHeader();
    if (!authHeader) {
        throw new Error("DID_API_KEY is not set");
    }
    
    const res = await fetch(`${DID_BASE}/talks/streams`, {
        method: "POST",
        headers: {
            Authorization: authHeader,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            source_url: DID_AVATAR_IMAGE
        })
    });

    if (!res.ok) {
        const errText = await res.text();
        let errMessage = `D-ID API error (${res.status}): ${errText}`;
        try {
            const errJson = JSON.parse(errText);
            errMessage = `D-ID API error (${res.status}): ${errJson.message || errJson.error || errText}`;
        } catch (e) {
            // Not JSON, use text as is
        }
        throw new Error(errMessage);
    }

    const data = await res.json();
    console.log("✅ D-ID stream response received");
    return data;
}

/**
 * Send WebRTC answer to D-ID
 */
async function sendDIDAnswer(streamId, sessionId, answer) {
    const authHeader = getDIDAuthHeader();
    const res = await fetch(`${DID_BASE}/talks/streams/${streamId}/sdp`, {
        method: "POST",
        headers: {
            Authorization: authHeader,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            session_id: sessionId,
            answer: answer
        })
    });

    if (!res.ok) {
        const err = await res.text();
        throw new Error(`D-ID Answer error: ${err}`);
    }

    return res.json();
}

/**
 * Send ICE candidate to D-ID
 */
async function sendDIDIceCandidate(streamId, sessionId, candidate) {
    const authHeader = getDIDAuthHeader();
    const res = await fetch(`${DID_BASE}/talks/streams/${streamId}/ice`, {
        method: "POST",
        headers: {
            Authorization: authHeader,
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            session_id: sessionId,
            candidate: candidate
        })
    });

    if (!res.ok) {
        const err = await res.text();
        console.warn(`D-ID ICE candidate error: ${err}`);
    }
}

/**
 * Send audio chunk to D-ID avatar
 */
async function sendAudioToDID(streamId, sessionId, audioBase64) {
    if (!streamId || !sessionId) {
        console.warn("⚠️ Cannot send audio: missing streamId or sessionId");
        return;
    }

    try {
        const authHeader = getDIDAuthHeader();
        const res = await fetch(`${DID_BASE}/talks/streams/${streamId}`, {
            method: "POST",
            headers: {
                Authorization: authHeader,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                session_id: sessionId,
                audio: {
                    type: "audio",
                    audio: audioBase64
                }
            })
        });

        if (!res.ok) {
            const err = await res.text();
            console.warn(`⚠️ D-ID audio send error: ${err}`);
        }
    } catch (error) {
        console.error("❌ Error sending audio to D-ID:", error);
    }
}

module.exports = {
    createDIDStream,
    sendAudioToDID,
    sendDIDAnswer,
    sendDIDIceCandidate
};