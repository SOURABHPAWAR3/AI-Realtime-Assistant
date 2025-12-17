# HeyGen Avatar Integration Setup Guide

This guide will help you set up the HeyGen streaming avatar with built-in voice chat.

## Prerequisites

1. **HeyGen API Key**: Get your API key from [HeyGen Dashboard](https://app.heygen.com/)
2. **Node.js**: v16 or higher
3. **npm**: Latest version

## Setup Steps

### 1. Install Dependencies

```bash
npm install
```

This will install:
- `@heygen/streaming-avatar` - HeyGen Streaming Avatar SDK
- `vite` - Build tool for the frontend
- Other required dependencies

### 2. Configure Environment Variables

Create a `.env` file in the `avatar-server` directory:

```env
HEYGEN_API_KEY=your_heygen_api_key_here
OPENAI_API_KEY=your_openai_api_key_here  # Optional, if you still need OpenAI
```

**Important**: Replace `your_heygen_api_key_here` with your actual HeyGen API key.

### 3. Start the Development Servers

You have two options:

#### Option A: Run Both Servers Together (Recommended)
```bash
npm run start:all
```

This will start:
- **Vite dev server** on `http://localhost:8000` (frontend)
- **Node.js API server** on `http://localhost:3000` (backend API)

#### Option B: Run Servers Separately

**Terminal 1 - Frontend (Vite):**
```bash
npm run dev
```

**Terminal 2 - Backend (API Server):**
```bash
npm start
```

### 4. Access the Application

Open your browser and navigate to:
```
http://localhost:8000
```

## Features

### Text Mode
- Type your questions in the text area
- Click "Send" or press Enter to send
- The avatar will respond with text and voice

### Voice Mode
- Click "Voice Mode" button (enabled after avatar initializes)
- Speak naturally to the avatar
- The avatar will listen and respond in real-time

## Troubleshooting

### Avatar Not Loading
1. Check that `HEYGEN_API_KEY` is set in your `.env` file
2. Check browser console for errors
3. Verify the API key is valid in HeyGen dashboard

### Token Fetch Error
1. Verify your HeyGen API key is correct
2. Check that the HeyGen API endpoint is accessible
3. Check server logs for detailed error messages

### Voice Mode Not Working
1. Ensure microphone permissions are granted in your browser
2. Check that the avatar stream is ready (status should show "Ready")
3. Try refreshing the page

### Port Already in Use
If port 8000 or 3000 is already in use:
- Change the port in `vite.config.js` (for Vite)
- Change the `PORT` environment variable (for Node server)

## API Endpoints

- `GET /api/heygen/token` - Fetches HeyGen access token
- `WS /ws/chat` - WebSocket connection for chat (legacy, may not be needed)

## Production Build

To build for production:

```bash
npm run build
```

This will create optimized files in the `dist` directory.

## Notes

- The built-in voice chat uses HeyGen's internal LLM and knowledge base
- For custom speech input, you would need to integrate your own STT solution
- The avatar uses the "default" avatar - you can change this in `main.js` by modifying the `avatarName` parameter

