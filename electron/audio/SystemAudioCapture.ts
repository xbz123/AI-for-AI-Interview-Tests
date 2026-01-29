import { EventEmitter } from 'events';
import { app } from 'electron';
import path from 'path';

let NativeModule: any = null;

try {
    NativeModule = require('../../native-module/index.node');
} catch (e) {
    console.error('[SystemAudioCapture] Failed to load native module:', e);
}

const { SystemAudioCapture: RustAudioCapture } = NativeModule || {};

export class SystemAudioCapture extends EventEmitter {
    private monitor: any = null;
    private isRecording: boolean = false;
    private deviceId: string | null = null;

    constructor(deviceId?: string | null) {
        super();
        this.deviceId = deviceId || null;
        if (!RustAudioCapture) {
            console.error('[SystemAudioCapture] Rust class implementation not found.');
        } else {
            console.log(`[SystemAudioCapture] Initialized with device: ${this.deviceId || 'default'}`);
            this.monitor = new RustAudioCapture(this.deviceId);
        }
    }

    public getSampleRate(): number {
        return this.monitor?.getSampleRate() || 16000;
    }

    /**
     * Start capturing audio
     */
    public start(): void {
        if (this.isRecording) return;

        if (!this.monitor) {
            console.error('[SystemAudioCapture] Monitor not initialized');
            return;
        }

        try {
            console.log('[SystemAudioCapture] Starting native capture...');

            this.monitor.start((chunk: Buffer) => {
                // The native module sends raw PCM bytes (Buffer)
                if (chunk && chunk.length > 0) {
                    console.log(`[SystemAudioCapture] Received chunk: ${chunk.length} bytes`);
                    this.emit('data', chunk);
                }
            });

            this.isRecording = true;
            this.emit('start');
        } catch (error) {
            console.error('[SystemAudioCapture] Failed to start:', error);
            this.emit('error', error);
        }
    }

    /**
     * Stop capturing
     */
    public stop(): void {
        if (!this.isRecording) return;

        console.log('[SystemAudioCapture] Stopping capture...');
        try {
            this.monitor?.stop();
        } catch (e) {
            console.error('[SystemAudioCapture] Error stopping:', e);
        }

        this.isRecording = false;
        this.emit('stop');
    }
}
