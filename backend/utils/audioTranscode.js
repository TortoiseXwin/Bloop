const { spawn } = require('child_process');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

// A short clip transcodes in well under a second; anything this slow is a stuck/hostile input.
const TRANSCODE_TIMEOUT_MS = 20000;
const MAX_CONCURRENT_TRANSCODES = 2;
let activeJobs = 0;
const jobWaiters = [];

const parseTime = (s) => {
  const [h, m, sec] = s.split(':').map(Number);
  return h * 3600 + m * 60 + sec;
};

/**
 * Transcode any browser recording (webm/opus, mp4/aac, ogg) to mono AAC m4a.
 * Duration is read from ffmpeg's progress output because MediaRecorder webm files
 * usually carry no duration header; the input's "Duration:" line is the fallback.
 * @returns {Promise<{ buffer: Buffer, durationSec: number }>}
 */
async function transcodeToM4a(inputBuffer, { maxSeconds = 10 } = {}) {
  // Bounded concurrency: a burst of uploads must not fork unlimited ffmpeg processes.
  if (activeJobs >= MAX_CONCURRENT_TRANSCODES) await new Promise(resolve => jobWaiters.push(resolve));
  else activeJobs++;
  try {
    return await transcodeNow(inputBuffer, maxSeconds);
  } finally {
    const next = jobWaiters.shift();
    if (next) next(); // hand the slot straight to the next waiter
    else activeJobs--;
  }
}

async function transcodeNow(inputBuffer, maxSeconds) {
  const id = crypto.randomUUID();
  const inPath = path.join(os.tmpdir(), `vi_${id}.in`);
  const outPath = path.join(os.tmpdir(), `vi_${id}.m4a`);
  await fs.writeFile(inPath, inputBuffer);

  try {
    let err = '';
    await new Promise((resolve, reject) => {
      // protocol_whitelist file: the input is untrusted, and a crafted playlist/concat file could otherwise
      // make ffmpeg fetch http(s)/tcp URLs (SSRF) from inside the server.
      const ff = spawn('ffmpeg', [
        '-hide_banner', '-nostdin', '-y', '-protocol_whitelist', 'file', '-i', inPath,
        '-vn', '-ac', '1', '-ar', '44100', '-c:a', 'aac', '-b:a', '64k',
        '-t', String(maxSeconds), '-movflags', '+faststart', outPath,
      ]);

      const timer = setTimeout(() => {
        ff.kill('SIGKILL');
        reject(new Error('ffmpeg timed out'));
      }, TRANSCODE_TIMEOUT_MS);

      ff.stderr.on('data', (d) => { err += d; });
      ff.on('error', (e) => { clearTimeout(timer); reject(e); });
      ff.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve(err);
        else reject(new Error(`ffmpeg exited ${code}`));
      });
    });

    const times = [...err.matchAll(/time=(\d+:\d+:\d+(?:\.\d+)?)/g)];
    let durationSec = times.length ? parseTime(times[times.length - 1][1]) : 0;
    if (!durationSec) {
      const header = err.match(/Duration:\s*(\d+:\d+:\d+(?:\.\d+)?)/);
      if (header) durationSec = Math.min(parseTime(header[1]), maxSeconds);
    }

    const buffer = await fs.readFile(outPath);
    return { buffer, durationSec };
  } finally {
    fs.unlink(inPath).catch(() => {});
    fs.unlink(outPath).catch(() => {});
  }
}

module.exports = { transcodeToM4a };


