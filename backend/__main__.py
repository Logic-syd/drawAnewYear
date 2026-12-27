"""Start the local workshop without exposing credentials on the command line."""
import getpass
import os
import uvicorn

if __name__ == "__main__":
    from .model import MODEL

    print("视觉模型", MODEL)
    if not os.getenv("DANQING_API_KEY") and os.getenv("DANQING_CACHE_ONLY") != "1":
        key = getpass.getpass("OpenAI API Key (hidden, Enter for cached results): ").strip()
        if key:
            os.environ["DANQING_API_KEY"] = key
        else:
            os.environ["DANQING_CACHE_ONLY"] = "1"
    uvicorn.run("backend.app:app", host="127.0.0.1", port=4188)
