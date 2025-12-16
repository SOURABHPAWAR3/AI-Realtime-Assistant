let peerConnection;
let streamId;
let sessionId;
let ws; // WebSocket connection
let useStaticAvatar = false;
let staticAvatarUrl = null;

const videoEl = document.getElementById("avatarVideo");

/**
 * Initialize static image avatar (no D-ID required)
 * @param {string} imageUrl - URL of the static image to display
 */
export function initStaticAvatar(imageUrl) {
    if (!videoEl) {
        console.error("❌ Video element not found!");
        return;
    }
    
    useStaticAvatar = true;
    staticAvatarUrl = imageUrl;
    
    // Convert video element to display image
    // We'll use a canvas or img overlay, or just set the video poster
    const img = document.createElement('img');
    img.src = imageUrl;
    img.style.width = '100%';
    img.style.height = '100%';
    img.style.objectFit = 'cover';
    img.style.borderRadius = '12px';
    img.id = 'staticAvatarImg';
    img.alt = 'AI Avatar';
    
    // Clear video element and add image
    videoEl.style.display = 'none';
    videoEl.parentNode.insertBefore(img, videoEl);
    
    console.log("✅ Static avatar initialized with image:", imageUrl);
    
    // Add speaking animation class when needed
    return img;
}

/**
 * Initialize WebRTC connection with D-ID
 * @param {WebSocket} websocket - WebSocket connection to use for signaling
 */
export async function initAvatar(websocket) {
    ws = websocket; // Store WebSocket reference
    
    if (!videoEl) {
        console.error("❌ Video element not found!");
        return;
    }
    
    peerConnection = new RTCPeerConnection({
        iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
    });

    // Connection state monitoring
    peerConnection.onconnectionstatechange = () => {
        console.log(`🔗 WebRTC connection state: ${peerConnection.connectionState}`);
        if (peerConnection.connectionState === "connected") {
            console.log("✅ WebRTC connected successfully!");
        } else if (peerConnection.connectionState === "failed") {
            console.error("❌ WebRTC connection failed");
        }
    };

    // ICE connection state monitoring
    peerConnection.oniceconnectionstatechange = () => {
        console.log(`🧊 ICE connection state: ${peerConnection.iceConnectionState}`);
    };

    // Attach remote stream to video element
    peerConnection.ontrack = (event) => {
        console.log("🎥 Avatar video stream received");
        if (event.streams && event.streams[0]) {
            videoEl.srcObject = event.streams[0];
            console.log("✅ Video stream attached to video element");
        }
    };

    // ICE candidate handling
    peerConnection.onicecandidate = (event) => {
        if (event.candidate) {
            sendSignal({
                type: "ice",
                candidate: event.candidate,
                stream_id: streamId,
                session_id: sessionId
            });
        } else {
            console.log("✅ All ICE candidates sent");
        }
    };

    console.log("✅ Avatar initialization ready, waiting for DID offer...");
}

/**
 * Add speaking animation to static avatar
 */
export function setAvatarSpeaking(isSpeaking) {
    if (useStaticAvatar) {
        const img = document.getElementById('staticAvatarImg');
        if (img) {
            if (isSpeaking) {
                img.classList.add('avatar-speaking');
            } else {
                img.classList.remove('avatar-speaking');
            }
        }
    }
}

/**
 * Handle DID offer and create answer
 * @param {RTCSessionDescriptionInit} offer - WebRTC offer from D-ID
 * @param {Array} iceServers - ICE servers configuration
 * @param {string} receivedStreamId - Stream ID from D-ID
 * @param {string} receivedSessionId - Session ID from D-ID
 */
export async function handleDIDOffer(offer, iceServers, receivedStreamId, receivedSessionId) {
    if (!peerConnection) {
        console.error("❌ PeerConnection not initialized");
        return;
    }
    
    try {
        // Store stream and session IDs
        streamId = receivedStreamId;
        sessionId = receivedSessionId;
        console.log(`✅ DID Stream ID: ${streamId}, Session ID: ${sessionId}`);
        
        // Update ICE servers if provided
        if (iceServers && iceServers.length > 0) {
            iceServers.forEach(server => {
                peerConnection.addIceServer(server);
            });
            console.log(`✅ Added ${iceServers.length} ICE servers`);
        }
        
        // Set remote description
        console.log("📥 Setting remote description...");
        await peerConnection.setRemoteDescription(new RTCSessionDescription(offer));
        console.log("✅ Remote description set");
        
        // Create answer
        console.log("📤 Creating WebRTC answer...");
        const answer = await peerConnection.createAnswer();
        await peerConnection.setLocalDescription(answer);
        console.log("✅ Created and set local description");
        
        // Send answer back to server
        sendSignal({
            type: "answer",
            answer: answer,
            stream_id: streamId,
            session_id: sessionId
        });
        console.log("✅ Sent WebRTC answer to server");
    } catch (error) {
        console.error("❌ Error handling DID offer:", error);
    }
}

/**
 * Handle signaling messages from backend
 */
function handleAvatarSignal(msg) {
    switch (msg.type) {

        case "stream_created":
            streamId = msg.stream_id;
            sessionId = msg.session_id;
            console.log("✅ Stream created", streamId);
            break;

        case "offer":
            peerConnection.setRemoteDescription(
                new RTCSessionDescription(msg.offer)
            );
            createAnswer();
            break;

        case "ice":
            peerConnection.addIceCandidate(msg.candidate);
            break;
    }
}

/**
 * Send signaling messages via WebSocket
 */
function sendSignal(payload) {
    if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
    } else {
        console.warn("WebSocket not ready, cannot send signal");
    }
}