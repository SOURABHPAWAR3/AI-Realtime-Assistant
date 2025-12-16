import os
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from dotenv import load_dotenv
import uuid
import chromadb
from openai import OpenAI
import uuid
from server.did_client import (
    createDIDSession,
    sendSDPAnswer,
    sendICECandidate
)


# Load environment variables
load_dotenv()

OPENAI_API_KEY = os.environ.get("OPENAI_API_KEY")
if not OPENAI_API_KEY:
    raise RuntimeError("OPENAI_API_KEY not set in .env")

# OpenAI client
openai_client = OpenAI(api_key=OPENAI_API_KEY)

# Chroma client
chroma_client = chromadb.PersistentClient(path="./storage/chroma")
collection = chroma_client.get_collection(name="local_docs")

app = FastAPI(title="Avatar Local RAG API")

# === CORS middleware setup ===
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Allow all origins for dev; restrict in prod!
    allow_credentials=True,
    allow_methods=["*"],  # Allow all methods (GET, POST, OPTIONS, etc.)
    allow_headers=["*"],  # Allow all headers
)

class Query(BaseModel):
    query: str
    top_k: int = 4

def get_query_embedding(text: str, model="text-embedding-3-small"):
    resp = openai_client.embeddings.create(model=model, input=text)
    return resp.data[0].embedding

# --- WebSocket Endpoint ---
@app.websocket("/ws/chat")
async def websocket_chat(ws: WebSocket):
    await ws.accept()
    session_id = str(uuid.uuid4())

    try:
        while True:
            data = await ws.receive_json()
            user_text = data.get("query", "").strip()

            if not user_text:
                await ws.send_json({"type": "error", "message": "Empty query"})
                continue

            # --- Embedding ---
            query_emb = get_query_embedding(user_text)

            # --- Retrieval ---
            results = collection.query(
                query_embeddings=[query_emb],
                n_results=4
            )
            docs = results.get("documents", [[]])[0]

            context_text = "\n\n".join(docs) if docs else "No context found."

            prompt = (
                f"Use the context below to answer the user query.\n\n"
                f"Context:\n{context_text}\n\n"
                f"User query:\n{user_text}"
            )

            # --- LLM ---
            resp = openai_client.chat.completions.create(
                model="gpt-4o-mini",
                messages=[{"role": "user", "content": prompt}],
                max_tokens=512,
            )

            answer = resp.choices[0].message.content

            # Send the response back via WebSocket
            await ws.send_json({
                "type": "assistant",
                "session_id": session_id,
                "answer": answer
            })

    except WebSocketDisconnect:
        print(f"WebSocket disconnected: {session_id}")

# --- HTTP Fallback Endpoint ---
@app.post("/chat")
async def chat(q: Query):
    if not q.query:
        raise HTTPException(status_code=400, detail="Empty query")

    # Embed
    query_emb = get_query_embedding(q.query)

    # Retrieve
    results = collection.query(
        query_embeddings=[query_emb],
        n_results=q.top_k
    )

    docs = results.get("documents", [[]])[0]

    if not docs:
        return {"query": q.query, "answer": "No matching context found."}

    # Build prompt
    context_text = "\n\n".join(docs)
    prompt = (
        f"Use the context below to answer the user query.\n\n"
        f"Context:\n{context_text}\n\n"
        f"User query:\n{q.query}"
    )

    # LLM call
    resp = openai_client.chat.completions.create(
        model="gpt-4o-mini",
        messages=[{"role": "user", "content": prompt}],
        max_tokens=512,
    )

    answer = resp.choices[0].message.content

    return {
        "query": q.query,
        "retrieved_docs": docs,
        "answer": answer
    }

