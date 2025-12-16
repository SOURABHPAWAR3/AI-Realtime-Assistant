#!/usr/bin/env python3
"""
RAG Helper Script for Node.js
Checks Chroma DB first, returns answer if found, otherwise returns None to use OpenAI
"""
import os
import sys
import json
from dotenv import load_dotenv
import chromadb
from openai import OpenAI

# Load environment variables
load_dotenv()

OPENAI_API_KEY = os.environ.get("OPENAI_API_KEY")
if not OPENAI_API_KEY:
    print(json.dumps({"error": "OPENAI_API_KEY not set"}))
    sys.exit(1)

# Initialize clients
openai_client = OpenAI(api_key=OPENAI_API_KEY)
chroma_client = chromadb.PersistentClient(path="./storage/chroma")

try:
    collection = chroma_client.get_collection(name="local_docs")
except:
    # Collection doesn't exist
    print(json.dumps({"found": False, "answer": None}))
    sys.exit(0)

def get_query_embedding(text: str, model="text-embedding-3-small"):
    """Get embedding for query text"""
    resp = openai_client.embeddings.create(model=model, input=text)
    return resp.data[0].embedding

def check_rag(query: str, similarity_threshold: float = 0.7):
    """
    Check if answer exists in database
    Returns answer if found with high similarity, otherwise None
    """
    try:
        # Get query embedding
        query_emb = get_query_embedding(query)
        
        # Query Chroma DB
        results = collection.query(
            query_embeddings=[query_emb],
            n_results=3  # Get top 3 most relevant
        )
        
        docs = results.get("documents", [[]])[0]
        distances = results.get("distances", [[]])[0]
        
        if not docs or not distances:
            return None
        
        # Check if we have relevant documents (lower distance = higher similarity)
        # Chroma returns distances, so we check if any are below threshold
        # For cosine distance, values closer to 0 = more similar
        # Typical good matches have distance < 0.3 (similarity > 0.7)
        min_distance = min(distances) if distances else 1.0
        
        # If we have good matches (distance < 0.3 means similarity > 0.7)
        # Lower threshold = stricter matching (only very relevant docs)
        distance_threshold = 0.3
        if min_distance < distance_threshold:
            # We found relevant documents in DB
            # Construct answer from the most relevant document(s)
            context_text = "\n\n".join(docs[:2])  # Use top 2 most relevant
            
            # Use LLM to generate answer from context (but context is from our DB)
            prompt = (
                f"Based on the following information, answer the user's question clearly and concisely. "
                f"If the information doesn't fully answer the question, say what you can based on the information provided.\n\n"
                f"Information:\n{context_text}\n\n"
                f"Question: {query}\n\n"
                f"Answer:"
            )
            
            resp = openai_client.chat.completions.create(
                model="gpt-4o-mini",
                messages=[{"role": "user", "content": prompt}],
                max_tokens=300,
                temperature=0.3
            )
            
            answer = resp.choices[0].message.content
            return {
                "found": True,
                "answer": answer,
                "source": "database",
                "similarity": 1 - min_distance
            }
        else:
            # Documents found but not similar enough
            return None
            
    except Exception as e:
        # If any error, fall back to OpenAI
        return None

# Main execution
if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(json.dumps({"error": "No query provided"}))
        sys.exit(1)
    
    query = sys.argv[1]
    result = check_rag(query)
    
    if result:
        print(json.dumps(result))
    else:
        print(json.dumps({"found": False, "answer": None}))

