# app/ingest.py
import os
from dotenv import load_dotenv
from pathlib import Path

import chromadb
from langchain_text_splitters import RecursiveCharacterTextSplitter

from openai import OpenAI  # new client API

load_dotenv()

OPENAI_API_KEY = os.getenv("OPENAI_API_KEY")
assert OPENAI_API_KEY, "Set OPENAI_API_KEY in .env"

# instantiate the new OpenAI client
client = OpenAI(api_key=OPENAI_API_KEY)

def get_openai_embeddings(texts, model="text-embedding-3-small"):
    """
    Uses the NEW v1 OpenAI Python SDK API
    to create embeddings for a list of texts.
    """
    response = client.embeddings.create(
        model=model,
        input=texts
    )
    # response.data is a list of embed objects
    # each has `.embedding`
    return [item.embedding for item in response.data]

def ingest_local_docs(docs_dir="data/docs", collection_name="local_docs"):
    # persistent local Chroma client
    client_db = chromadb.PersistentClient(path="./storage/chroma")

    # create or get the collection
    collection = client_db.get_or_create_collection(name=collection_name)

    docs = []
    ids = []
    metadatas = []

    p = Path(docs_dir)
    for i, fp in enumerate(sorted(p.glob("**/*.txt"))):
        text = fp.read_text(encoding="utf-8")
        
        splitter = RecursiveCharacterTextSplitter(chunk_size=800, chunk_overlap=100)
        chunks = splitter.split_text(text)

        for j, chunk in enumerate(chunks):
            ids.append(f"{fp.name}-{j}")
            docs.append(chunk)
            metadatas.append({"source": str(fp)})

    if not docs:
        print("No documents found in", docs_dir)
        return

    print(f"Computing {len(docs)} embeddings via OpenAI...")
    embeddings = get_openai_embeddings(docs)

    collection.add(
        ids=ids,
        documents=docs,
        metadatas=metadatas,
        embeddings=embeddings
    )

    print(f"Ingested {len(docs)} chunks into Chroma collection '{collection_name}'")

if __name__ == "__main__":
    ingest_local_docs()
