// ================================
// PCM Worklet for Audio Capture
// ================================

class PCMWorklet extends AudioWorkletProcessor {
    process(inputs) {
        const input = inputs[0];
        if (!input || !input[0]) return true;

        const channelData = input[0];
        const buffer = new ArrayBuffer(channelData.length * 2); // PCM16 = 2 bytes per sample
        const view = new DataView(buffer);

        for (let i = 0; i < channelData.length; i++) {
            let sample = Math.max(-1, Math.min(1, channelData[i]));
            view.setInt16(i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
        }

        // Post ArrayBuffer to main thread (transferred for efficiency)
        this.port.postMessage(buffer, [buffer]);

        return true;
    }
}

registerProcessor("pcm-worklet", PCMWorklet);