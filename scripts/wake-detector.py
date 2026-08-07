#!/usr/bin/env python3
"""
scripts/wake-detector.py

Persistent TCP server for wake word detection.
Expects raw PCM16 16kHz stream from a client (e.g. Node bridge).
Sends back JSONL events when a wake word is detected.
"""

import argparse
import socket
import json
import logging
import numpy as np

# Configure logging
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")

try:
    import openwakeword
    from openwakeword.model import Model
except ImportError:
    logging.error("openwakeword not installed. Please run: pip install openwakeword")
    exit(1)

def main():
    parser = argparse.ArgumentParser(description="Hermes Wake Word TCP Server")
    parser.add_argument("--host", type=str, default="127.0.0.1", help="TCP Host")
    parser.add_argument("--port", type=int, default=8766, help="TCP Port")
    parser.add_argument("--model", type=str, default="hey_jarvis", help="Wake word model name or path")
    parser.add_argument("--threshold", type=float, default=0.5, help="Wake word trigger threshold")
    
    args = parser.parse_args()

    # Initialize openWakeWord Model
    logging.info(f"Loading openWakeWord model: {args.model}")
    oww_model = Model(wakeword_models=[args.model], inference_framework="onnx")
    # For openwakeword, internal state accumulates.
    # Predict is called with chunks. Standard chunk is 1280 samples (2560 bytes).
    CHUNK_SIZE_SAMPLES = 1280
    CHUNK_SIZE_BYTES = CHUNK_SIZE_SAMPLES * 2

    # Start TCP Server
    server_socket = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    server_socket.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    server_socket.bind((args.host, args.port))
    server_socket.listen(1)
    
    logging.info(f"Wake detector listening on tcp://{args.host}:{args.port}")

    while True:
        try:
            client, addr = server_socket.accept()
            logging.info(f"Client connected from {addr}")
            
            # Reset model state for a new connection to prevent false triggers from previous audio
            oww_model.reset()
            buffer = bytearray()
            
            while True:
                data = client.recv(4096)
                if not data:
                    logging.info("Client disconnected.")
                    break
                
                buffer.extend(data)
                
                # Process all complete chunks in the buffer
                while len(buffer) >= CHUNK_SIZE_BYTES:
                    chunk = buffer[:CHUNK_SIZE_BYTES]
                    del buffer[:CHUNK_SIZE_BYTES]
                    
                    # Convert bytes to int16 numpy array
                    audio_data = np.frombuffer(chunk, dtype=np.int16)
                    
                    # Run inference
                    prediction = oww_model.predict(audio_data)
                    
                    # Check scores
                    for mdl, score in prediction.items():
                        if score >= args.threshold:
                            # Send JSONL event
                            event = {
                                "event": "wake",
                                "model": mdl,
                                "score": float(score)
                            }
                            try:
                                client.sendall((json.dumps(event) + "\n").encode('utf-8'))
                                logging.info(f"Wake word detected! model={mdl} score={score:.3f}")
                                # Reset model state to avoid continuous triggering
                                oww_model.reset()
                            except BrokenPipeError:
                                break
        except KeyboardInterrupt:
            logging.info("Shutting down...")
            break
        except Exception as e:
            logging.error(f"Error handling connection: {e}")
        finally:
            if 'client' in locals() and client:
                client.close()

    server_socket.close()

if __name__ == "__main__":
    main()
