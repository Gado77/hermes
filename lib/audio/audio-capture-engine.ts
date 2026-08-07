/**
 * lib/audio/audio-capture-engine.ts
 *
 * Singleton audio capture engine.
 * Ensures only ONE `getUserMedia` and ONE `AudioContext` is ever created,
 * regardless of how many times the Gemini Live session connects/disconnects.
 */

type PcmCallback = (buffer: ArrayBuffer) => void;

class AudioCaptureEngine {
  private static instance: AudioCaptureEngine | null = null;

  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private analyser: AnalyserNode | null = null;

  private activeDestinations = new Set<string>();
  private pcmCallbacks = new Set<PcmCallback>();
  private pcmProduced = false;
  public ready = false;

  private constructor() {}

  public static getInstance(): AudioCaptureEngine {
    if (!AudioCaptureEngine.instance) {
      AudioCaptureEngine.instance = new AudioCaptureEngine();
    }
    return AudioCaptureEngine.instance;
  }

  /**
   * Initializes the microphone if not already active.
   */
  public async initialize(): Promise<void> {
    if (this.audioCtx && this.stream && this.workletNode) {
      return; // Already initialized
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });

      this.audioCtx = new AudioContext();
      if (this.audioCtx.state === "suspended") {
        await this.audioCtx.resume();
      }

      await this.audioCtx.audioWorklet.addModule("/pcm-capture.worklet.js");

      const source = this.audioCtx.createMediaStreamSource(this.stream);
      this.workletNode = new AudioWorkletNode(this.audioCtx, "pcm-capture");
      source.connect(this.workletNode);
      this.workletNode.connect(this.audioCtx.destination);

      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 512;
      source.connect(this.analyser);

      this.workletNode.port.onmessage = (e: MessageEvent<{ type: string; buffer: ArrayBuffer }>) => {
        if (e.data.type !== "pcm") return;
        
        if (!this.pcmProduced) {
          this.pcmProduced = true;
          this.ready = true;
        }

        // Dispatch PCM buffer to all registered callbacks
        for (const cb of this.pcmCallbacks) {
          cb(e.data.buffer);
        }
      };

      // Wait until PCM is actually produced or timeout
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => {
          if (!this.pcmProduced) {
            this.cleanup();
            reject(new Error("AudioWorklet failed to produce PCM frames within timeout."));
          }
        }, 3000);

        const checkReady = setInterval(() => {
          if (this.pcmProduced) {
            clearTimeout(timeout);
            clearInterval(checkReady);
            resolve();
          }
        }, 50);
      });

    } catch (err) {
      this.cleanup();
      throw err;
    }
  }

  /**
   * Add a destination identifier to keep the mic alive.
   */
  public addDestination(id: string) {
    this.activeDestinations.add(id);
  }

  /**
   * Remove a destination. If no destinations remain, the mic is turned off completely.
   */
  public removeDestination(id: string) {
    this.activeDestinations.delete(id);
    if (this.activeDestinations.size === 0) {
      this.cleanup();
    }
  }

  /**
   * Register a callback to receive PCM chunks.
   */
  public onPcmData(cb: PcmCallback) {
    this.pcmCallbacks.add(cb);
  }

  /**
   * Unregister a PCM callback.
   */
  public offPcmData(cb: PcmCallback) {
    this.pcmCallbacks.delete(cb);
  }

  /**
   * Returns the analyser node for visualizers (e.g. micLevel).
   */
  public getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  /**
   * Completely shuts down the microphone and context.
   */
  private cleanup() {
    this.workletNode?.disconnect();
    this.workletNode = null;

    this.analyser?.disconnect();
    this.analyser = null;

    this.audioCtx?.close().catch(() => {});
    this.audioCtx = null;

    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    
    this.pcmProduced = false;
    this.ready = false;
  }
}

export const audioCaptureEngine = AudioCaptureEngine.getInstance();
