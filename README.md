# AI Avatar Assistant - Real-Time Voice Conversation

A real-time AI Avatar assistant that interacts like a human, supporting live voice conversations using browser-based speech-to-text, a retrieval-augmented LLM backend for accurate responses, and real-time text-to-speech.

## 🎯 Project Status

- ✅ **Step 1**: Backend Foundation (FastAPI + Environment Setup)
- ✅ **Step 2**: RAG Pipeline (Chroma + OpenAI Embeddings)
- ✅ **Step 3**: Real-Time Communication (WebSockets)
- ✅ **Step 4**: Real-Time Speech-to-Text (STT)
- ✅ **Step 5**: Real-Time Text-to-Speech (TTS) - **COMPLETED**
- ⏳ **Step 6**: Video Avatar with Lip-Sync (D-ID Realtime) - *Pending*
- ⏳ **Step 7**: Full-Duplex & Production Hardening - *Pending*

## 🚀 Features

- **Real-Time Voice Input**: Speak naturally, the AI listens via browser microphone
- **RAG-Powered Responses**: Answers are grounded in your local documents using Chroma vector database
- **Real-Time Voice Output**: AI speaks back with natural-sounding voice
- **WebSocket Communication**: Low-latency, persistent connections
- **Modern UI**: Beautiful, responsive interface with status indicators

## 📋 Prerequisites

- Node.js (v16 or higher)
- Python 3.8 or higher
- OpenAI API key with access to:
  - GPT-4o-mini (for text generation)
  - GPT-4o Realtime API (for STT/TTS)
  - Embeddings API (text-embedding-3-small)

## 🛠️ Setup Instructions

### 1. Install Dependencies

**Node.js dependencies:**
```bash
cd avatar-server
npm install
```

**Python dependencies:**
```bash
pip install -r requirements.txt
```

### 2. Configure Environment Variables

Create a `.env` file in the `avatar-server` directory:

```env
OPENAI_API_KEY=sk-proj-your-api-key-here
```

**Important**: Get your API key from [OpenAI Platform](https://platform.openai.com/api-keys)

### 3. Ingest Documents (RAG Setup)

Add your documents to `data/docs/` directory (as `.txt` files), then run:

```bash
cd avatar-server
python -m app.ingest
```

This will:
- Split documents into chunks
- Generate embeddings using OpenAI
- Store them in Chroma vector database

### 4. Start the Servers

**Terminal 1 - Node.js WebSocket Server:**
```bash
cd avatar-server
npm start
```

Server will run on `http://localhost:8000`

**Terminal 2 - FastAPI Backend (Optional, for RAG queries):**
```bash
cd avatar-server
uvicorn app.main:app --reload --port 8001
```

## 🎮 Usage

1. Open your browser and navigate to `http://localhost:8000`
2. **Text Input** (Recommended for RAG): 
   - Type your question and click "Send"
   - **RAG works perfectly** - checks database first, then OpenAI
3. **Voice Input**: 
   - Click "🎤 Start Talking" and speak your question
   - **Note**: RAG check requires transcription. If transcription isn't available, OpenAI will respond directly.
   - For best RAG results with voice, use HTTPS (browser Speech Recognition requires HTTPS)
4. The AI will:
   - Process your query using RAG (if transcription available)
   - Generate a response
   - Display the text response
   - **Speak the response aloud** (TTS)

## 📁 Project Structure

```
avatar-server/
├── app/
│   ├── main.py          # FastAPI backend with RAG
│   └── ingest.py        # Document ingestion script
├── web/
│   ├── index.html       # Main UI
│   ├── main.js          # WebSocket client & orchestration
│   ├── stt.js           # Speech-to-Text module
│   ├── tts.js           # Text-to-Speech module
│   └── pcm-worklet.js   # Audio processing worklet
├── data/
│   └── docs/            # Your documents (add .txt files here)
├── storage/
│   └── chroma/          # Chroma vector database
├── server.js            # Node.js WebSocket server
├── package.json         # Node.js dependencies
├── requirements.txt     # Python dependencies
└── .env                 # Environment variables (create this)
```

## 🔧 Technical Details

### Architecture

1. **Frontend (Browser)**:
   - Captures microphone audio using Web Audio API
   - Converts audio to PCM16 via AudioWorklet
   - Sends audio chunks to server via WebSocket
   - Receives and plays TTS audio chunks

2. **Node.js Server**:
   - Acts as WebSocket proxy between browser and OpenAI Realtime API
   - Forwards audio input to OpenAI
   - Receives audio/text responses and forwards to browser

3. **FastAPI Backend** (Optional):
   - Handles RAG queries with Chroma
   - Can be integrated for document-based responses

### Audio Format

- **Input (STT)**: PCM16, 16kHz, mono
- **Output (TTS)**: PCM16, 24kHz, mono
- **Format**: Base64 encoded binary data over WebSocket

## 🐛 Troubleshooting

### No Audio Output

1. Check browser console for errors
2. Ensure microphone permissions are granted
3. Verify WebSocket connection is established
4. Check that OpenAI API key is valid and has Realtime API access

### WebSocket Connection Issues

1. Ensure Node.js server is running on port 8000
2. Check firewall settings
3. Verify no other service is using port 8000

### API Key Issues

1. Ensure `.env` file exists in `avatar-server/` directory
2. Verify API key format: `sk-proj-...`
3. Check API key has necessary permissions

## 🔒 Security Notes

- **Never commit `.env` file** to version control
- API keys are loaded from environment variables
- In production, use proper secret management
- Restrict CORS origins in production

## 📝 Next Steps (Future Enhancements)

- **Step 6**: Integrate D-ID Realtime for video avatar with lip-sync
- **Step 7**: Add interruption handling, overlapping speech, production optimizations

## 📄 License

ISC

## 🙏 Acknowledgments

Built with:
- OpenAI Realtime API
- FastAPI
- ChromaDB
- Web Audio API
- WebSockets

