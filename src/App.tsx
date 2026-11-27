import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
  Send,
  Search,
  CheckCircle2,
  AlertTriangle,
  Award,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  X,
  Lock,
  Eye,
  UserCheck,
  UserX,
  MessageCircle,
  Wifi,
  Battery,
  Settings,
  Sliders,
  Radio,
  Laptop,
  Loader2,
  HelpCircle,
} from 'lucide-react';

/**
 * ============================================================================
 * 1. AUDIO & VOICE ENGINE (STUDIO AI + SMART NEXT-STEP PRE-FETCHING)
 * ============================================================================
 */
function base64ToArrayBuffer(base64) {
  const binaryString = window.atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes.buffer;
}

async function fetchWithBackoff(url, options, maxRetries = 2) {
  let delay = 700;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetch(url, options);
      if (response.ok) return response;
      if ((response.status !== 429 && response.status < 500) || attempt === maxRetries) {
        throw new Error(`HTTP ${response.status}`);
      }
    } catch (err) {
      if (attempt === maxRetries) throw err;
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
    delay *= 2;
  }
}

const STUDIO_VOICES = [
  { id: 'Achird', label: 'Achird (Friendly & Warm)' },
  { id: 'Aoede', label: 'Aoede (Breezy & Natural)' },
  { id: 'Leda', label: 'Leda (Youthful & Clear)' },
  { id: 'Zephyr', label: 'Zephyr (Bright & Cheerful)' },
  { id: 'Autonoe', label: 'Autonoe (Curious & Enthusiastic)' },
  { id: 'Laomedeia', label: 'Laomedeia (Upbeat & Lively)' },
  { id: 'Callirrhoe', label: 'Callirrhoe (Relaxed & Chatty)' },
  { id: 'Sulafat', label: 'Sulafat (Gentle & Reassuring)' },
  { id: 'Puck', label: 'Puck (Casual & Energetic)' },
  { id: 'Kore', label: 'Kore (Clear & Crisp)' },
];

function useDualVoiceEngine() {
  const [muted, setMuted] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isLoadingVoice, setIsLoadingVoice] = useState(false);
  const [browserVoices, setBrowserVoices] = useState([]);

  // Default Cast: Achird (Story Narrator) & Aoede (Message Sender)
  const [narratorVoice, setNarratorVoice] = useState({
    engine: 'studio',
    id: 'Achird',
    name: 'Achird (Studio AI)',
  });
  const [senderVoice, setSenderVoice] = useState({
    engine: 'studio',
    id: 'Aoede',
    name: 'Aoede (Studio AI)',
  });

  const mutedRef = useRef(false);
  const audioCtxRef = useRef(null);
  const sourceNodeRef = useRef(null);
  const activeBufferRef = useRef(null);
  const playStartedAtRef = useRef(0);
  const pausedStateRef = useRef(null);
  const browserPausedRef = useRef(false);
  const lastUtteranceRef = useRef(null);
  const cacheRef = useRef({});
  const inFlightRef = useRef({});
  const requestCounterRef = useRef(0);

  const unlockAudio = useCallback(() => {
    if (typeof window === 'undefined') return null;
    if (!audioCtxRef.current) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) audioCtxRef.current = new AudioCtx();
    }
    if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }
    return audioCtxRef.current;
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    const loadVoices = () => {
      const list = synth
        .getVoices()
        .filter((v) => v.name.startsWith('Microsoft') && v.lang.startsWith('en'));
      if (list.length > 0) setBrowserVoices(list);
    };
    loadVoices();
    if (typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', loadVoices);
      return () => synth.removeEventListener('voiceschanged', loadVoices);
    } else {
      synth.onvoiceschanged = loadVoices;
    }
  }, []);

  const stop = useCallback(() => {
    requestCounterRef.current += 1;
    pausedStateRef.current = null;
    browserPausedRef.current = false;
    activeBufferRef.current = null;
    lastUtteranceRef.current = null;
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.onended = null;
        sourceNodeRef.current.stop();
        sourceNodeRef.current.disconnect();
      } catch {
        // Ignore already stopped source
      }
      sourceNodeRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser quirks
      }
    }
    setIsSpeaking(false);
    setIsLoadingVoice(false);
  }, []);

  const speakBrowserFallback = useCallback(
    (text, role, voiceObj = null) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      try {
        window.speechSynthesis.cancel();
        browserPausedRef.current = false;
        const utterance = new SpeechSynthesisUtterance(text);
        if (voiceObj) utterance.voice = voiceObj;
        utterance.pitch = role === 'narrator' ? 1.0 : 0.96;
        utterance.rate = role === 'narrator' ? 0.98 : 1.03;
        setIsSpeaking(true);
        utterance.onend = () => {
          setIsSpeaking(false);
          browserPausedRef.current = false;
          if (lastUtteranceRef.current) lastUtteranceRef.current.completed = true;
        };
        utterance.onerror = () => {
          setIsSpeaking(false);
          browserPausedRef.current = false;
        };
        window.speechSynthesis.speak(utterance);
      } catch {
        setIsSpeaking(false);
      }
    },
    []
  );

  const fetchStudioAudioBuffer = useCallback(
    async (text, role = 'narrator') => {
      const chosen = role === 'sender' ? senderVoice : narratorVoice;
      const cacheKey = `${chosen.id}:${role}:${text}`;

      if (cacheRef.current[cacheKey]) {
        return cacheRef.current[cacheKey];
      }
      if (inFlightRef.current[cacheKey]) {
        return inFlightRef.current[cacheKey];
      }

      const stylePrompt =
        role === 'sender'
          ? `Say casually like a friendly teenager sending a direct message: ${text}`
          : `Say in a warm, clear, friendly narrator voice for a Year 9 online safety game: ${text}`;

      const fetchPromise = (async () => {
        const ctx = unlockAudio();
        if (!ctx) throw new Error('AudioContext unavailable');

        const apiKey = '';
        const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${apiKey}`;

        const response = await fetchWithBackoff(apiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: stylePrompt }] }],
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: chosen.id },
                },
              },
            },
            model: 'gemini-2.5-flash-preview-tts',
          }),
        });

        const result = await response.json();
        const parts = result?.candidates?.[0]?.content?.parts || [];
        const part = parts.find((p) => p.inlineData && p.inlineData.data);
        const audioData = part?.inlineData?.data;
        const mimeType = part?.inlineData?.mimeType || 'audio/L16;rate=24000';

        if (!audioData) throw new Error('Empty audio payload');

        const rateMatch = mimeType.match(/rate=(\d+)/);
        const sampleRate = rateMatch ? parseInt(rateMatch[1], 10) : 24000;
        const pcmBuffer = base64ToArrayBuffer(audioData);
        const pcm16 = new Int16Array(pcmBuffer);

        const audioBuffer = ctx.createBuffer(1, pcm16.length, sampleRate);
        const channelData = audioBuffer.getChannelData(0);
        for (let i = 0; i < pcm16.length; i++) {
          channelData[i] = pcm16[i] / 32768.0;
        }
        cacheRef.current[cacheKey] = audioBuffer;
        return audioBuffer;
      })().finally(() => {
        delete inFlightRef.current[cacheKey];
      });

      inFlightRef.current[cacheKey] = fetchPromise;
      return fetchPromise;
    },
    [senderVoice, narratorVoice, unlockAudio]
  );

  const prefetch = useCallback(
    (text, role = 'narrator') => {
      if (!text) return;
      const chosen = role === 'sender' ? senderVoice : narratorVoice;
      if (chosen.engine === 'browser') return;
      fetchStudioAudioBuffer(text, role).catch(() => {});
    },
    [senderVoice, narratorVoice, fetchStudioAudioBuffer]
  );

  const startBufferPlayback = useCallback(
    async (audioBuffer, offsetSeconds = 0) => {
      const ctx = unlockAudio();
      if (!ctx || !audioBuffer) return;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      setIsLoadingVoice(false);
      setIsSpeaking(true);

      const safeOffset = Math.max(0, Math.min(offsetSeconds, Math.max(0, audioBuffer.duration - 0.05)));
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(ctx.destination);
      sourceNodeRef.current = source;
      activeBufferRef.current = audioBuffer;
      playStartedAtRef.current = ctx.currentTime - safeOffset;

      source.onended = () => {
        setIsSpeaking(false);
        if (sourceNodeRef.current === source) sourceNodeRef.current = null;
        activeBufferRef.current = null;
        pausedStateRef.current = null;
        if (lastUtteranceRef.current) {
          lastUtteranceRef.current.completed = true;
        }
      };
      source.start(0, safeOffset);
    },
    [unlockAudio]
  );

  const speak = useCallback(
    async (text, role = 'narrator') => {
      if (!text) return;

      // If currently muted, record this latest screen/message text and pre-fetch it so unmuting reads it immediately
      if (mutedRef.current) {
        pausedStateRef.current = null;
        browserPausedRef.current = false;
        lastUtteranceRef.current = { text, role, completed: false };
        prefetch(text, role);
        return;
      }

      stop();
      lastUtteranceRef.current = { text, role, completed: false };
      const currentReqId = requestCounterRef.current;
      const chosen = role === 'sender' ? senderVoice : narratorVoice;

      if (chosen.engine === 'browser') {
        const match = browserVoices.find((v) => v.voiceURI === chosen.id) || null;
        speakBrowserFallback(text, role, match);
        return;
      }

      const cacheKey = `${chosen.id}:${role}:${text}`;

      try {
        if (!cacheRef.current[cacheKey]) {
          setIsLoadingVoice(true);
        }
        const audioBuffer = await fetchStudioAudioBuffer(text, role);
        if (requestCounterRef.current !== currentReqId || mutedRef.current) return;
        await startBufferPlayback(audioBuffer, 0);
      } catch {
        if (requestCounterRef.current === currentReqId && !mutedRef.current) {
          setIsLoadingVoice(false);
          speakBrowserFallback(text, role);
        }
      }
    },
    [
      stop,
      prefetch,
      senderVoice,
      narratorVoice,
      browserVoices,
      speakBrowserFallback,
      fetchStudioAudioBuffer,
      startBufferPlayback,
    ]
  );

  const toggleMute = useCallback(() => {
    const nextMuted = !mutedRef.current;
    mutedRef.current = nextMuted;
    setMuted(nextMuted);

    if (nextMuted) {
      // Muting: cancel any pending fetch and pause active audio cleanly so it can resume on unmute
      requestCounterRef.current += 1;
      setIsLoadingVoice(false);

      if (sourceNodeRef.current && activeBufferRef.current && audioCtxRef.current) {
        const elapsed = Math.max(0, audioCtxRef.current.currentTime - playStartedAtRef.current);
        if (elapsed < activeBufferRef.current.duration - 0.08 && lastUtteranceRef.current) {
          pausedStateRef.current = {
            text: lastUtteranceRef.current.text,
            role: lastUtteranceRef.current.role,
            buffer: activeBufferRef.current,
            offset: elapsed,
          };
        }
        try {
          sourceNodeRef.current.onended = null;
          sourceNodeRef.current.stop();
          sourceNodeRef.current.disconnect();
        } catch {
          // Ignore already stopped source
        }
        sourceNodeRef.current = null;
        activeBufferRef.current = null;
        setIsSpeaking(false);
      } else if (
        typeof window !== 'undefined' &&
        'speechSynthesis' in window &&
        window.speechSynthesis.speaking
      ) {
        try {
          window.speechSynthesis.pause();
          browserPausedRef.current = true;
          setIsSpeaking(false);
        } catch {
          // Ignore browser quirks
        }
      }
    } else {
      // Unmuting: resume mid-sentence if paused, or read the latest screen/message if changed while muted
      if (
        browserPausedRef.current &&
        typeof window !== 'undefined' &&
        'speechSynthesis' in window
      ) {
        browserPausedRef.current = false;
        try {
          window.speechSynthesis.resume();
          setIsSpeaking(true);
          return;
        } catch {
          // Fall through to re-speak if browser resume failed
        }
      }

      if (pausedStateRef.current) {
        const paused = pausedStateRef.current;
        pausedStateRef.current = null;
        startBufferPlayback(paused.buffer, paused.offset);
        return;
      }

      if (lastUtteranceRef.current && !lastUtteranceRef.current.completed) {
        speak(lastUtteranceRef.current.text, lastUtteranceRef.current.role);
      }
    }
  }, [speak, startBufferPlayback]);

  // Play cheerful "ya-haa!" rising chime on score gain, or downward "wah-wah" drop on score loss
  const playScoreSfx = useCallback(
    (isPositive) => {
      if (mutedRef.current) return;
      const ctx = unlockAudio();
      if (!ctx) return;
      const now = ctx.currentTime;

      if (isPositive) {
        const notes = [
          { freq: 523.25, start: 0, dur: 0.14, gain: 0.16, type: 'triangle' },
          { freq: 659.25, start: 0.11, dur: 0.16, gain: 0.18, type: 'triangle' },
          { freq: 783.99, start: 0.21, dur: 0.34, gain: 0.2, type: 'triangle' },
          { freq: 1046.5, start: 0.24, dur: 0.38, gain: 0.14, type: 'sine' },
        ];
        notes.forEach(({ freq, start, dur, gain, type }) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = type;
          osc.frequency.setValueAtTime(freq, now + start);
          if (freq >= 783) {
            osc.frequency.exponentialRampToValueAtTime(freq * 1.04, now + start + dur);
          }
          g.gain.setValueAtTime(0.001, now + start);
          g.gain.linearRampToValueAtTime(gain, now + start + 0.025);
          g.gain.exponentialRampToValueAtTime(0.001, now + start + dur);
          osc.connect(g);
          g.connect(ctx.destination);
          osc.start(now + start);
          osc.stop(now + start + dur + 0.02);
        });
      } else {
        const notes = [
          { freq: 349.23, endFreq: 329.63, start: 0, dur: 0.22, gain: 0.16 },
          { freq: 329.63, endFreq: 311.13, start: 0.22, dur: 0.22, gain: 0.16 },
          { freq: 311.13, endFreq: 261.63, start: 0.44, dur: 0.48, gain: 0.18 },
        ];
        notes.forEach(({ freq, endFreq, start, dur, gain }) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sawtooth';
          const filter = ctx.createBiquadFilter();
          filter.type = 'lowpass';
          filter.frequency.setValueAtTime(950, now + start);

          osc.frequency.setValueAtTime(freq, now + start);
          osc.frequency.exponentialRampToValueAtTime(endFreq, now + start + dur);

          g.gain.setValueAtTime(0.001, now + start);
          g.gain.linearRampToValueAtTime(gain, now + start + 0.03);
          g.gain.exponentialRampToValueAtTime(0.001, now + start + dur);

          osc.connect(filter);
          filter.connect(g);
          g.connect(ctx.destination);
          osc.start(now + start);
          osc.stop(now + start + dur + 0.02);
        });
      }
    },
    [muted, unlockAudio]
  );

  return {
    muted,
    toggleMute,
    isSpeaking,
    isLoadingVoice,
    speak,
    prefetch,
    stop,
    playScoreSfx,
    narratorVoice,
    setNarratorVoice,
    senderVoice,
    setSenderVoice,
    browserVoices,
  };
}

/**
 * ============================================================================
 * 2. ANIMATED NUMBER HOOK (KINETIC SCOREBOARD)
 * ============================================================================
 */
function useAnimatedNumber(target, duration = 450) {
  const [display, setDisplay] = useState(target);
  const previousRef = useRef(target);

  useEffect(() => {
    const startVal = previousRef.current;
    const diff = target - startVal;
    if (diff === 0) return;

    let frameId;
    const startTime = performance.now();

    const step = (now) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(startVal + diff * eased));
      if (progress < 1) {
        frameId = requestAnimationFrame(step);
      } else {
        previousRef.current = target;
      }
    };

    frameId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frameId);
  }, [target, duration]);

  return display;
}

/**
 * ============================================================================
 * 3. OFFICIAL BADGES, SCENARIO NODES & QUIZ DATA (FROM Level1_2.md)
 * ============================================================================
 */
const BADGES = {
  digital_detective: {
    id: 'digital_detective',
    title: 'Digital Detective',
    description: 'Investigated profiles and identified warning signs.',
    color: 'from-indigo-500 to-purple-600',
  },
  curious_investigator: {
    id: 'curious_investigator',
    title: 'Curious Investigator',
    description: 'Asked questions before sharing information.',
    color: 'from-sky-500 to-blue-600',
  },
  privacy_protector: {
    id: 'privacy_protector',
    title: 'Privacy Protector',
    description: 'Protected personal information and accounts.',
    color: 'from-emerald-500 to-teal-600',
  },
  security_champion: {
    id: 'security_champion',
    title: 'Security Champion',
    description: 'Consistently protected personal information.',
    color: 'from-amber-400 to-orange-500',
  },
};

const PROFILE_CLUES = [
  {
    id: 'avatar',
    label: 'Cartoon Avatar',
    badgeText: 'EVIDENCE #01',
    title: 'Generic Cartoon Avatar — No Real Photos',
    detail:
      'Accounts created to hide someone’s real identity often use cartoon illustrations or stolen images instead of genuine photos with real friends.',
    xp: 10,
    x: 24,
    y: 34,
  },
  {
    id: 'ratio',
    label: '3 / 850 Ratio',
    badgeText: 'EVIDENCE #02',
    title: 'Suspicious Ratio: 3 Followers vs. 850 Following',
    detail:
      'Following hundreds of accounts while having almost no followers back is a classic sign of a brand-new or mass-adding stranger account.',
    xp: 10,
    x: 68,
    y: 33,
  },
  {
    id: 'posts',
    label: '0 Posts',
    badgeText: 'EVIDENCE #03',
    title: 'Zero Posts or Activity History',
    detail:
      'A real Year 9 student usually has posts, tagged friends, or everyday activity. Zero posts means there is no way to verify who she really is.',
    xp: 10,
    x: 42,
    y: 63,
  },
  {
    id: 'created',
    label: 'Joined Yesterday',
    badgeText: 'EVIDENCE #04',
    title: 'Account Created: Yesterday',
    detail:
      'Brand-new accounts messaging students right away are a major social engineering red flag—especially when they claim to know people near you.',
    xp: 10,
    x: 73,
    y: 78,
  },
];

const CHAT_NODES = {
  stage1_school: {
    id: 'stage1_school',
    stepLabel: 'Stage 1 of 3 • School Info',
    sophieMsg:
      'Heyy! Thanks for chatting . I think we might have mutual friends! Which school do you go to?',
    choices: [
      {
        id: 's1_safe_ask',
        label: '“Wait—how do you know me? Who are our mutual friends?”',
        miaReply: 'Wait—how do you know me? Who are our mutual friends?',
        sophieReply:
          'Umm we probably have friends from around town! Anyway I’m way more active on TikTok and Snapchat—what are your usernames so I can add you there?',
        xpDelta: 15,
        safetyDelta: 5,
        unlockBadge: 'curious_investigator',
        feedback:
          'Smart move! Questioning suspicious requests before sharing personal details earns you Curious Investigator.',
        nextNode: 'stage2_socials',
      },
      {
        id: 's1_safe_refuse',
        label: '“I don’t share my school name with people I haven’t met in real life.”',
        miaReply: 'I don’t share my school name with people I haven’t met in real life.',
        sophieReply:
          'Haha fair enough, I respect that! I’m way more active on TikTok and Snapchat anyway—what are your usernames so I can add you there?',
        xpDelta: 15,
        safetyDelta: 5,
        feedback:
          'Great boundary! Never tell a stranger online which school you attend.',
        nextNode: 'stage2_socials',
      },
      {
        id: 's1_risky_school',
        label: '“I go to Saint Mary High in Year 9!”',
        miaReply: 'I go to Saint Mary High in Year 9!',
        sophieReply:
          'Oh my god, no way, Saint Mary High is so close to me!! I’m way more active on TikTok and Snapchat though—what are your usernames so I can add you there?',
        xpDelta: -10,
        safetyDelta: -25,
        feedback:
          'Warning! Telling a stranger your exact school and year group reveals where you can be found every weekday.',
        nextNode: 'stage2_socials',
      },
    ],
  },
  stage2_socials: {
    id: 'stage2_socials',
    stepLabel: 'Stage 2 of 3 • Other Social Accounts',
    sophieMsg:
      'Haha fair enough! I’m way more active on TikTok and Snapchat anyway—what are your usernames so I can add you there?',
    choices: [
      {
        id: 's2_safe_keep_private',
        label: '“I keep my TikTok and Snapchat private for real-life friends only.”',
        miaReply: 'I keep my TikTok and Snapchat private for real-life friends only.',
        sophieReply:
          'Aww come on, don’t be shy! Instagram DMs are super glitchy for me. Send me your phone number so we can message on WhatsApp instead!',
        xpDelta: 15,
        safetyDelta: 5,
        feedback:
          'Well done! Linking multiple social accounts lets strangers piece together your digital footprint and location.',
        nextNode: 'stage3_phone',
      },
      {
        id: 's2_risky_handles',
        label: '“Sure, my TikTok is @mia_oakridge09 and my Snap is mia.y9!”',
        miaReply: 'Sure, my TikTok is @mia_oakridge09 and my Snap is mia.y9!',
        sophieReply:
          'Awesome, I just found your TikTok and requested your Snap! Instagram DMs are super glitchy for me though. Send me your phone number so we can message on WhatsApp instead!',
        xpDelta: -10,
        safetyDelta: -25,
        feedback:
          'Watch out! Sharing other social media handles gives strangers access to your videos, Snap Map, and friend list.',
        nextNode: 'stage3_phone',
      },
    ],
  },
  stage3_phone: {
    id: 'stage3_phone',
    stepLabel: 'Stage 3 of 3 • Phone Number Request',
    sophieMsg:
      'Instagram DMs are super glitchy for me. Send me your phone number so we can message on WhatsApp instead!',
    choices: [
      {
        id: 's3_safe_block',
        label: '“No, I never give out my phone number online.” (Block & Report)',
        miaReply: 'No, I never give out my phone number online.',
        sophieReply:
          'Wait why are you being so secretive?? Come on, everyone shares their number...',
        xpDelta: 20,
        safetyDelta: 10,
        feedback:
          'Brilliant! Moving a chat off-platform and asking for your phone number is a classic social engineering tactic. Blocking and reporting keeps you safe!',
        outcome: 'safe_end',
      },
      {
        id: 's3_risky_number',
        label: '“Okay, my number is 07700 900412—text me!”',
        miaReply: 'Okay, my number is 07700 900412—text me!',
        sophieReply:
          'Got it!! Texting you on WhatsApp right now.',
        xpDelta: -15,
        safetyDelta: -35,
        feedback:
          'High Risk! Once a stranger has your phone number, they can contact you outside Instagram, find linked accounts, or spam/harass you.',
        outcome: 'risky_end',
      },
    ],
  },
};

const REFLECTION_QUIZ = [
  {
    id: 'q1',
    question:
      'Which warning signs on @sophie_x14’s Instagram profile showed she might not be who she claimed to be?',
    options: [
      {
        id: 'q1a',
        letter: 'Option A',
        text: 'A cartoon avatar, 0 posts, 3 followers vs. 850 following, and an account created yesterday.',
        correct: true,
        explanation:
          'Spot on! Combining multiple profile clues is the best way to spot a fake or suspicious account.',
      },
      {
        id: 'q1b',
        letter: 'Option B',
        text: 'She had a purple background on her profile banner.',
        correct: false,
        explanation:
          'Profile colours don’t prove anything—look at account age, posts, photos, and follower ratio.',
      },
      {
        id: 'q1c',
        letter: 'Option C',
        text: 'She sent a follow request during the morning.',
        correct: false,
        explanation:
          'Time of day isn’t a red flag, whereas 0 posts and a brand-new account are strong warning signs.',
      },
    ],
  },
  {
    id: 'q2',
    question:
      'How did @sophie_x14 use social engineering during the direct message conversation?',
    options: [
      {
        id: 'q2a',
        letter: 'Option A',
        text: 'She immediately demanded Mia’s bank password in the very first word.',
        correct: false,
        explanation:
          'Social engineers rarely start with extreme demands—they build friendliness first.',
      },
      {
        id: 'q2b',
        letter: 'Option B',
        text: 'She acted friendly and gradually escalated from school name, to TikTok/Snapchat, to asking for Mia’s phone number.',
        correct: true,
        explanation:
          'Exactly! Gradual escalation builds false trust so you lower your guard step by step.',
      },
      {
        id: 'q2c',
        letter: 'Option C',
        text: 'She sent Mia a school homework worksheet.',
        correct: false,
        explanation:
          'She kept pushing for personal information: school, other social handles, and phone number.',
      },
    ],
  },
  {
    id: 'q3',
    question:
      'What is the safest action when an online stranger keeps asking for your school, social handles, or phone number?',
    options: [
      {
        id: 'q3a',
        letter: 'Option A',
        text: 'Share just your phone number so you can see their profile picture on WhatsApp.',
        correct: false,
        explanation:
          'Never share your phone number to verify a stranger—that gives them direct private access to you.',
      },
      {
        id: 'q3b',
        letter: 'Option B',
        text: 'Refuse to share personal details, block and report the account, and tell a trusted adult.',
        correct: true,
        explanation:
          '100% right! Protecting your personal info, blocking/reporting, and telling a trusted adult keeps you completely safe.',
      },
      {
        id: 'q3c',
        letter: 'Option C',
        text: 'Give them your school name only if they promise they are in Year 9.',
        correct: false,
        explanation:
          'Anyone online can claim to be a Year 9 student—never trust unverified claims with your real location.',
      },
    ],
  },
];

/**
 * ============================================================================
 * 4. CUSTOM SVG COMPONENTS (UNIVERSITY LOGO, MIA AVATAR, SOPHIE AVATAR, BEDROOM, IG LOGO)
 * ============================================================================
 */
function UniversityOfHullLogo({ className = 'w-28 h-auto' }) {
  return (
    <svg
      viewBox="0 0 220 74"
      className={className}
      role="img"
      aria-label="University of Hull"
    >
      {/* Heraldic Shield */}
      <g>
        {/* Shield Outer Shape */}
        <path
          d="M6 4 H56 V40 C56 56, 31 69, 31 69 C31 69, 6 56, 6 40 Z"
          fill="#FFFFFF"
          stroke="#0E1B4D"
          strokeWidth="2.4"
        />
        {/* Lower Navy Field with Wavy Top */}
        <path
          d="M7.2 26 Q14 22 20 26 T32 26 T44 26 T54.8 26 V40 C54.8 54.8, 31 67.5, 31 67.5 C31 67.5, 7.2 54.8, 7.2 40 Z"
          fill="#0E1B4D"
        />
        {/* Flying Dove in Upper White Chief */}
        <g fill="none" stroke="#0E1B4D" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 16 C25 13, 33 13, 38 15 C40 14, 42 14, 43 15 C41 16, 39 17, 37 18 C33 20, 26 20, 21 16 Z" fill="#FFFFFF" />
          <path d="M28 14 C25 9, 21 7, 17 8 C20 11, 22 13, 25 15" fill="#FFFFFF" />
          <path d="M31 14 C29 8, 26 6, 23 6 C25 9, 27 12, 29 14" fill="#FFFFFF" />
        </g>
        {/* Central Flaming Torch */}
        <g fill="#FFFFFF">
          <polygon points="29,39 33,39 32,54 30,54" />
          <rect x="28" y="37.5" width="6" height="2" rx="0.8" />
          <path d="M31 28 C33.5 31, 34 34.5, 31 37 C28 34.5, 28.5 31, 31 28 Z" />
          <path d="M27.5 31 C28.5 33, 29 35.5, 28 37" fill="none" stroke="#FFFFFF" strokeWidth="1.1" strokeLinecap="round" />
          <path d="M34.5 31 C33.5 33, 33 35.5, 34 37" fill="none" stroke="#FFFFFF" strokeWidth="1.1" strokeLinecap="round" />
        </g>
        {/* Left White Rose */}
        <g transform="translate(17, 42)" fill="#FFFFFF">
          <circle cx="0" cy="-3.2" r="2.2" />
          <circle cx="3" cy="-1" r="2.2" />
          <circle cx="1.9" cy="2.6" r="2.2" />
          <circle cx="-1.9" cy="2.6" r="2.2" />
          <circle cx="-3" cy="-1" r="2.2" />
          <circle cx="0" cy="0" r="1.4" fill="#0E1B4D" />
        </g>
        {/* Right White Fleur-de-lis */}
        <g transform="translate(45, 42)" fill="#FFFFFF">
          <path d="M0 -5 C1.6 -2.5, 1.6 0.5, 0 3 C-1.6 0.5, -1.6 -2.5, 0 -5 Z" />
          <path d="M0 1 C2.5 -1.5, 5 0, 3.5 2.5 C2.2 3.2, 1 2.5, 0 1 Z" />
          <path d="M0 1 C-2.5 -1.5, -5 0, -3.5 2.5 C-2.2 3.2, -1 2.5, 0 1 Z" />
          <rect x="-3" y="2.2" width="6" height="1.3" rx="0.6" />
          <polygon points="-1.2,3.5 1.2,3.5 0,5.5" />
        </g>
        {/* Bottom Coronet / Crown */}
        <g transform="translate(31, 57)" fill="none" stroke="#FFFFFF" strokeWidth="1.4" strokeLinejoin="round">
          <path d="M-7 0 L-8.5 -4.5 L-4 -2 L0 -5.5 L4 -2 L8.5 -4.5 L7 0 Z" fill="#FFFFFF" fillOpacity="0.2" />
          <line x1="-7" y1="2" x2="7" y2="2" />
        </g>
      </g>

      {/* UNIVERSITY of HULL Typography */}
      <text
        x="67"
        y="30"
        fill="#0E1B4D"
        fontFamily="Georgia, 'Times New Roman', serif"
        fontSize="16.5"
        fontWeight="700"
        letterSpacing="1.3"
      >
        UNIVERSITY
      </text>
      <text
        x="68"
        y="60"
        fill="#0E1B4D"
        fontFamily="Georgia, 'Times New Roman', serif"
        fontSize="21"
        fontStyle="italic"
        fontWeight="600"
      >
        of
      </text>
      <text
        x="95"
        y="60"
        fill="#0E1B4D"
        fontFamily="Georgia, 'Times New Roman', serif"
        fontSize="30"
        fontWeight="700"
        letterSpacing="1.6"
      >
        HULL
      </text>
    </svg>
  );
}

function InstagramLogo({ className = 'w-6 h-6' }) {
  return (
    <svg viewBox="0 0 36 36" className={className}>
      <defs>
        <linearGradient id="igGrad" x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#FD5949" />
          <stop offset="50%" stopColor="#D6249F" />
          <stop offset="100%" stopColor="#285AEB" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="32" height="32" rx="9" fill="url(#igGrad)" />
      <rect
        x="7.5"
        y="7.5"
        width="21"
        height="21"
        rx="6"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="2.3"
      />
      <circle cx="18" cy="18" r="5" fill="none" stroke="#FFFFFF" strokeWidth="2.3" />
      <circle cx="24.5" cy="11.5" r="1.5" fill="#FFFFFF" />
    </svg>
  );
}

function MiaAvatar({ config, className = 'w-24 h-24', size = 96 }) {
  const {
    skinTone = '#FDE0C8',
    hairColor = '#3B2314',
    hairStyle = 'long',
    eyeColor = '#2563EB',
    outfitStyle = 'hoodie',
    outfitColor = '#7C4DFF',
    accessory = 'headphones',
  } = config || {};

  return (
    <svg
      viewBox="0 0 140 140"
      width={size}
      height={size}
      className={`block shrink-0 ${className}`}
    >
      <defs>
        <radialGradient id="miaBg" cx="50%" cy="35%" r="65%">
          <stop offset="0%" stopColor="#F5F3FF" />
          <stop offset="100%" stopColor="#E0E7FF" />
        </radialGradient>
        <linearGradient id="hairShine" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>

      <circle cx="70" cy="70" r="68" fill="url(#miaBg)" />

      {/* Back Hair Layer */}
      {hairStyle === 'long' && (
        <path
          d="M32 62 C30 96, 36 122, 46 128 L94 128 C104 122, 110 96, 108 62 Z"
          fill={hairColor}
        />
      )}
      {hairStyle === 'bob' && (
        <path
          d="M34 58 C32 84, 38 98, 48 100 L92 100 C102 98, 108 84, 106 58 Z"
          fill={hairColor}
        />
      )}
      {hairStyle === 'ponytail' && (
        <path
          d="M92 42 C114 44, 122 68, 112 94 C107 84, 102 68, 94 58 Z"
          fill={hairColor}
        />
      )}
      {hairStyle === 'buns' && (
        <>
          <circle cx="38" cy="34" r="14" fill={hairColor} />
          <circle cx="102" cy="34" r="14" fill={hairColor} />
        </>
      )}

      {/* Neck & Shoulders / Outfit */}
      <rect x="61" y="88" width="18" height="18" rx="7" fill={skinTone} />
      <path
        d="M28 134 C30 108, 46 100, 70 100 C94 100, 110 108, 112 134 Z"
        fill={outfitColor}
      />

      {outfitStyle === 'hoodie' && (
        <>
          <path
            d="M52 101 Q70 114 88 101"
            fill="none"
            stroke="#FFFFFF"
            strokeOpacity="0.45"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <line x1="62" y1="108" x2="62" y2="122" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
          <line x1="78" y1="108" x2="78" y2="122" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
        </>
      )}
      {outfitStyle === 'jacket' && (
        <>
          <path d="M56 101 L70 134 L84 101 Z" fill="#FFFFFF" />
          <path d="M54 101 L64 134" stroke="#1E293B" strokeOpacity="0.25" strokeWidth="2" />
          <path d="M86 101 L76 134" stroke="#1E293B" strokeOpacity="0.25" strokeWidth="2" />
        </>
      )}
      {outfitStyle === 'varsity' && (
        <>
          <path d="M28 134 C30 112, 42 104, 52 102 L52 134 Z" fill="#FFFFFF" fillOpacity="0.85" />
          <path d="M112 134 C110 112, 98 104, 88 102 L88 134 Z" fill="#FFFFFF" fillOpacity="0.85" />
          <path d="M56 101 L70 116 L84 101" fill="none" stroke="#FBBF24" strokeWidth="2.5" />
        </>
      )}

      {/* Face */}
      <ellipse cx="70" cy="64" rx="27" ry="30" fill={skinTone} />

      {/* Front Hair / Swept Fringe */}
      <path
        d="M42 60 C42 34, 98 34, 98 60 C92 46, 78 44, 68 50 C58 44, 48 48, 42 60 Z"
        fill={hairColor}
      />
      <path
        d="M46 46 C58 36, 82 36, 94 46 C82 40, 58 40, 46 46 Z"
        fill="url(#hairShine)"
      />

      {/* Eyebrows */}
      <path d="M53 54 Q58 51 63 54" fill="none" stroke={hairColor} strokeWidth="2" strokeLinecap="round" />
      <path d="M77 54 Q82 51 87 54" fill="none" stroke={hairColor} strokeWidth="2" strokeLinecap="round" />

      {/* Expressive Eyes */}
      <circle cx="58" cy="63" r="4.8" fill="#FFFFFF" />
      <circle cx="82" cy="63" r="4.8" fill="#FFFFFF" />
      <circle cx="58" cy="63" r="3.4" fill={eyeColor} />
      <circle cx="82" cy="63" r="3.4" fill={eyeColor} />
      <circle cx="58" cy="63" r="1.8" fill="#0F172A" />
      <circle cx="82" cy="63" r="1.8" fill="#0F172A" />
      <circle cx="59.3" cy="61.6" r="1.1" fill="#FFFFFF" />
      <circle cx="83.3" cy="61.6" r="1.1" fill="#FFFFFF" />

      {/* Rosy Cheeks & Friendly Smile */}
      <ellipse cx="51" cy="71" rx="4.5" ry="2.5" fill="#F43F5E" fillOpacity="0.25" />
      <ellipse cx="89" cy="71" rx="4.5" ry="2.5" fill="#F43F5E" fillOpacity="0.25" />
      <path
        d="M62 75 Q70 82 78 75"
        fill="none"
        stroke="#BE123C"
        strokeWidth="2.4"
        strokeLinecap="round"
      />

      {/* Accessories */}
      {accessory === 'headphones' && (
        <>
          <path
            d="M39 60 C39 32, 101 32, 101 60"
            fill="none"
            stroke="#1E293B"
            strokeWidth="4.5"
            strokeLinecap="round"
          />
          <rect x="34" y="54" width="9" height="18" rx="4.5" fill="#7C4DFF" stroke="#1E293B" strokeWidth="1.5" />
          <rect x="97" y="54" width="9" height="18" rx="4.5" fill="#7C4DFF" stroke="#1E293B" strokeWidth="1.5" />
        </>
      )}
      {accessory === 'glasses' && (
        <>
          <rect x="49" y="57" width="17" height="12" rx="4" fill="#FFFFFF" fillOpacity="0.2" stroke="#1E293B" strokeWidth="2" />
          <rect x="74" y="57" width="17" height="12" rx="4" fill="#FFFFFF" fillOpacity="0.2" stroke="#1E293B" strokeWidth="2" />
          <line x1="66" y1="62" x2="74" y2="62" stroke="#1E293B" strokeWidth="2" />
        </>
      )}
      {accessory === 'star' && (
        <polygon
          points="90,42 92,47 97,47 93,50 94,55 90,52 86,55 87,50 83,47 88,47"
          fill="#FBBF24"
          stroke="#D97706"
          strokeWidth="1"
        />
      )}
    </svg>
  );
}

function SophieAvatar({ className = 'w-12 h-12' }) {
  return (
    <svg viewBox="0 0 100 100" className={className}>
      <defs>
        <linearGradient id="sophieBg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FDE68A" />
          <stop offset="50%" stopColor="#FBCFE8" />
          <stop offset="100%" stopColor="#DDD6FE" />
        </linearGradient>
      </defs>
      <circle cx="50" cy="50" r="48" fill="url(#sophieBg)" />
      {/* Blonde/Caramel Wavy Hair */}
      <path
        d="M24 46 C22 72, 26 88, 34 92 L66 92 C74 88, 78 72, 76 46 Z"
        fill="#D97706"
      />
      {/* Pastel Pink Top */}
      <path d="M22 96 C24 78, 36 73, 50 73 C64 73, 76 78, 78 96 Z" fill="#EC4899" />
      {/* Face */}
      <ellipse cx="50" cy="48" rx="19" ry="21" fill="#FDE6D4" />
      {/* Swept Bangs */}
      <path
        d="M31 44 C32 25, 68 25, 69 44 C63 34, 54 34, 48 39 C41 34, 35 36, 31 44 Z"
        fill="#D97706"
      />
      {/* Hair Clip */}
      <rect x="61" y="34" width="7" height="3" rx="1.5" fill="#F43F5E" />
      {/* Eyes */}
      <circle cx="42" cy="47" r="2.6" fill="#1E293B" />
      <circle cx="58" cy="47" r="2.6" fill="#1E293B" />
      <circle cx="43" cy="46" r="0.9" fill="#FFFFFF" />
      <circle cx="59" cy="46" r="0.9" fill="#FFFFFF" />
      {/* Blush & Smile */}
      <circle cx="37" cy="53" r="2.5" fill="#FB7185" fillOpacity="0.35" />
      <circle cx="63" cy="53" r="2.5" fill="#FB7185" fillOpacity="0.35" />
      <path d="M44 56 Q50 61 56 56" fill="none" stroke="#BE123C" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Scenic Nature-Window Bedroom with Wooden Desk, Laptop & Tappable Phone
 */
function BedroomIllustration({ miaConfig, onTapDeskPhone }) {
  return (
    <div className="relative w-full h-56 rounded-2xl overflow-hidden border-2 border-purple-200 shadow-inner select-none">
      <svg viewBox="0 0 380 230" className="w-full h-full">
        <defs>
          <linearGradient id="wallGrad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#F5F3FF" />
            <stop offset="100%" stopColor="#EDE9FE" />
          </linearGradient>
          <linearGradient id="skyGrad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#7DD3FC" />
            <stop offset="100%" stopColor="#E0F2FE" />
          </linearGradient>
          <linearGradient id="deskWood" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#D97706" />
            <stop offset="50%" stopColor="#B45309" />
            <stop offset="100%" stopColor="#92400E" />
          </linearGradient>
          <clipPath id="bedroomWindowClip">
            <rect x="24" y="16" width="210" height="122" rx="10" />
          </clipPath>
        </defs>

        {/* Warm Bedroom Wall */}
        <rect x="0" y="0" width="380" height="230" fill="url(#wallGrad)" />

        {/* Panoramic Window with Real Nature View & Moving Clouds */}
        <g>
          {/* Window Sky */}
          <rect x="24" y="16" width="210" height="122" rx="10" fill="url(#skyGrad)" />
          {/* Warm Sun & Drifting Clouds Clipped Inside Window */}
          <g clipPath="url(#bedroomWindowClip)">
            <circle cx="195" cy="40" r="14" fill="#FDE047" fillOpacity="0.95" />
            <g fill="#FFFFFF" fillOpacity="0.92" className="animate-cloud-slow">
              <circle cx="58" cy="42" r="10" />
              <circle cx="70" cy="40" r="12" />
              <circle cx="83" cy="43" r="9" />
            </g>
            <g fill="#FFFFFF" fillOpacity="0.88" className="animate-cloud-fast">
              <circle cx="142" cy="54" r="8" />
              <circle cx="153" cy="51" r="10.5" />
              <circle cx="164" cy="54" r="8" />
            </g>
          </g>
          {/* Distant Rolling Green Hills */}
          <path d="M24 106 Q80 82 140 102 T234 96 L234 138 L24 138 Z" fill="#4ADE80" />
          <path d="M24 116 Q105 94 185 114 T234 108 L234 138 L24 138 Z" fill="#16A34A" />
          {/* Lush Trees Outside Window */}
          <g>
            <rect x="49" y="102" width="5" height="24" fill="#78350F" />
            <circle cx="51" cy="94" r="15" fill="#15803D" />
            <circle cx="43" cy="99" r="11" fill="#22C55E" />
            <circle cx="59" cy="98" r="11" fill="#16A34A" />

            <rect x="198" y="98" width="5" height="26" fill="#78350F" />
            <circle cx="200" cy="89" r="16" fill="#15803D" />
            <circle cx="191" cy="94" r="11" fill="#22C55E" />
          </g>
          {/* Window Frame & Panes */}
          <rect
            x="24"
            y="16"
            width="210"
            height="122"
            rx="10"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="6"
          />
          <line x1="129" y1="16" x2="129" y2="138" stroke="#FFFFFF" strokeWidth="4" />
          <line x1="24" y1="77" x2="234" y2="77" stroke="#FFFFFF" strokeWidth="3.5" />
        </g>

        {/* Wall Shelf & Plant on Right */}
        <rect x="262" y="48" width="92" height="6" rx="3" fill="#B45309" />
        <rect x="274" y="26" width="12" height="22" rx="2" fill="#7C4DFF" />
        <rect x="288" y="30" width="10" height="18" rx="2" fill="#EC4899" />
        <path d="M324 48 L328 34 L340 34 L344 48 Z" fill="#F59E0B" />
        <circle cx="334" cy="27" r="9" fill="#16A34A" />

        {/* Mia Seated at Her Desk with Natural Blinking Eyes */}
        <g transform="translate(46, 86)">
          <circle cx="46" cy="36" r="24" fill={miaConfig?.hairColor || '#3B2314'} />
          <path
            d="M18 82 C20 62, 32 56, 46 56 C60 56, 72 62, 74 82 Z"
            fill={miaConfig?.outfitColor || '#7C4DFF'}
          />
          <ellipse cx="46" cy="37" rx="16" ry="18" fill={miaConfig?.skinTone || '#FDE0C8'} />
          <path
            d="M30 34 C32 18, 60 18, 62 34 C56 26, 42 26, 30 34 Z"
            fill={miaConfig?.hairColor || '#3B2314'}
          />
          <g className="animate-student-blink" style={{ transformOrigin: '46px 37px' }}>
            <circle cx="41" cy="37" r="2.3" fill="#1E293B" />
            <circle cx="52" cy="37" r="2.3" fill="#1E293B" />
            <circle cx="41.7" cy="36.2" r="0.7" fill="#FFFFFF" />
            <circle cx="52.7" cy="36.2" r="0.7" fill="#FFFFFF" />
          </g>
          <path d="M42 44 Q47 48 52 44" fill="none" stroke="#BE123C" strokeWidth="1.8" strokeLinecap="round" />
        </g>

        {/* Realistic Wooden Desk Surface */}
        <polygon points="0,156 380,156 380,230 0,230" fill="url(#deskWood)" />
        <line x1="0" y1="156" x2="380" y2="156" stroke="#F59E0B" strokeWidth="3" />

        {/* Open Powered-On Modern Laptop on Desk */}
        <g transform="translate(116, 102)">
          {/* Soft Screen Glow Aura */}
          <rect
            x="4"
            y="-4"
            width="104"
            height="70"
            rx="10"
            fill="#38BDF8"
            fillOpacity="0.18"
            className="animate-screen-glow"
          />
          {/* Laptop Lid / Screen */}
          <rect x="8" y="0" width="96" height="62" rx="6" fill="#1E293B" stroke="#475569" strokeWidth="2" />
          <rect x="13" y="5" width="86" height="51" rx="3" fill="#0F172A" />
          {/* Active Code / Study Lines & Blinking Cursor on Laptop Screen */}
          <rect x="20" y="13" width="42" height="4" rx="2" fill="#38BDF8" />
          <rect x="20" y="22" width="64" height="3.5" rx="1.5" fill="#A78BFA" />
          <rect x="20" y="30" width="52" height="3.5" rx="1.5" fill="#34D399" />
          <rect x="20" y="38" width="34" height="3.5" rx="1.5" fill="#FBBF24" />
          <rect
            x="58"
            y="38"
            width="5"
            height="4"
            rx="1"
            fill="#FFFFFF"
            className="animate-cursor-blink"
          />
          {/* Laptop Base + Power LED */}
          <polygon points="0,62 112,62 120,72 -8,72" fill="#CBD5E1" />
          <circle cx="56" cy="67" r="2" fill="#22C55E" className="animate-pulse" />
        </g>

        {/* Warm Study Mug */}
        <g transform="translate(248, 146)">
          <rect x="0" y="6" width="20" height="22" rx="4" fill="#FFFFFF" />
          <path d="M20 10 Q27 10 27 17 Q27 24 20 24" fill="none" stroke="#FFFFFF" strokeWidth="3" />
        </g>

        {/* Vibrating Lifelike Smartphone on Desk Receiving Instagram Message */}
        <g
          transform="translate(292, 134)"
          onClick={onTapDeskPhone}
          className="cursor-pointer"
        >
          {/* Expanding Incoming Message Wave Ripples */}
          <rect
            x="-8"
            y="-8"
            width="62"
            height="90"
            rx="16"
            fill="none"
            stroke="#EC4899"
            strokeWidth="2.5"
            className="animate-msg-ripple"
          />
          <rect
            x="-4"
            y="-4"
            width="54"
            height="82"
            rx="13"
            fill="#EC4899"
            fillOpacity="0.25"
            className="animate-pulse"
          />
          {/* Vibrating Phone Group */}
          <g className="animate-phone-vibrate" style={{ transformOrigin: '23px 37px' }}>
            {/* Vibration Motion Lines */}
            <path d="M-5 14 Q-9 22 -5 30" fill="none" stroke="#EC4899" strokeWidth="2" strokeLinecap="round" />
            <path d="M51 14 Q55 22 51 30" fill="none" stroke="#EC4899" strokeWidth="2" strokeLinecap="round" />
            {/* Phone Body */}
            <rect x="0" y="0" width="46" height="74" rx="10" fill="#0F172A" stroke="#334155" strokeWidth="2" />
            <rect x="4" y="5" width="38" height="64" rx="7" fill="#1E1B4B" />
            {/* Incoming IG Notification Pill */}
            <rect x="7" y="14" width="32" height="26" rx="5" fill="#EC4899" />
            <circle cx="15" cy="23" r="4" fill="#FDE68A" />
            <rect x="21" y="20" width="14" height="3" rx="1.5" fill="#FFFFFF" />
            <rect x="21" y="26" width="11" height="2.5" rx="1" fill="#FBCFE8" />
            <text
              x="23"
              y="36"
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="4.6"
              fontWeight="bold"
            >
              1 NEW MSG
            </text>
            <text
              x="23"
              y="56"
              textAnchor="middle"
              fill="#F9A8D4"
              fontSize="6.5"
              fontWeight="bold"
            >
              TAP ME!
            </text>
          </g>
        </g>
      </svg>
    </div>
  );
}

/**
 * ============================================================================
 * 5. OPTION 3.3: INTERACTIVE MAGNIFYING-GLASS INVESTIGATION COMPONENT
 * ============================================================================
 */
function InteractiveMagnifyingInvestigation({ foundClues, onDiscoverClue, onComplete, onBack }) {
  const containerRef = useRef(null);
  const [lensPos, setLensPos] = useState({ x: 50, y: 45 });
  const [isDragging, setIsDragging] = useState(false);
  const [activeClue, setActiveClue] = useState(null);

  const checkProximity = useCallback(
    (nx, ny) => {
      for (const clue of PROFILE_CLUES) {
        const dist = Math.hypot(nx - clue.x, ny - clue.y);
        if (dist <= 16) {
          setActiveClue(clue);
          if (!foundClues.includes(clue.id)) {
            onDiscoverClue(clue);
          }
          return;
        }
      }
    },
    [foundClues, onDiscoverClue]
  );

  const updatePointerPos = (clientX, clientY) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const nx = Math.max(8, Math.min(92, ((clientX - rect.left) / rect.width) * 100));
    const ny = Math.max(10, Math.min(90, ((clientY - rect.top) / rect.height) * 100));
    setLensPos({ x: nx, y: ny });
    checkProximity(nx, ny);
  };

  const handleHotspotTap = (clue) => {
    setLensPos({ x: clue.x, y: clue.y });
    setActiveClue(clue);
    if (!foundClues.includes(clue.id)) {
      onDiscoverClue(clue);
    }
  };

  const allFound = foundClues.length === PROFILE_CLUES.length;

  return (
    <div className="bg-white rounded-3xl p-4 shadow-md border border-purple-100 space-y-3 animate-fade-in">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-0.5 px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-extrabold cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
          )}
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#7C4DFF]">
              Digital Detective • Profile Scan
            </span>
            <h2 className="font-heading text-sm font-extrabold text-slate-900">
              Inspect @sophie_x14’s Profile
            </h2>
          </div>
        </div>
        <span className="px-2.5 py-1 rounded-full bg-purple-100 text-[#7C4DFF] font-heading font-extrabold text-xs shrink-0">
          {foundClues.length} / {PROFILE_CLUES.length} Clues
        </span>
      </div>

      <p className="text-[11px] font-bold text-slate-600">
        Drag the magnifying glass or tap the pulsing radar targets to uncover red flags:
      </p>

      {/* Interactive Instagram Profile Card Canvas */}
      <div
        ref={containerRef}
        onMouseDown={(e) => {
          setIsDragging(true);
          updatePointerPos(e.clientX, e.clientY);
        }}
        onMouseMove={(e) => {
          if (isDragging) updatePointerPos(e.clientX, e.clientY);
        }}
        onMouseUp={() => setIsDragging(false)}
        onMouseLeave={() => setIsDragging(false)}
        onTouchStart={(e) => {
          setIsDragging(true);
          if (e.touches[0]) updatePointerPos(e.touches[0].clientX, e.touches[0].clientY);
        }}
        onTouchMove={(e) => {
          if (e.touches[0]) updatePointerPos(e.touches[0].clientX, e.touches[0].clientY);
        }}
        onTouchEnd={() => setIsDragging(false)}
        className="relative rounded-2xl bg-gradient-to-b from-slate-50 to-purple-50/60 border-2 border-slate-200 p-3.5 h-60 overflow-hidden touch-none select-none cursor-grab active:cursor-grabbing"
      >
        {/* Simulated Instagram Profile Layout */}
        <div className="flex items-center justify-between border-b border-slate-200 pb-2 mb-2.5">
          <div className="flex items-center gap-1.5">
            <InstagramLogo className="w-4 h-4" />
            <span className="font-heading font-extrabold text-xs text-slate-900">@sophie_x14</span>
          </div>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
            Private Account
          </span>
        </div>

        <div className="flex items-center gap-3 mb-3">
          <div className="p-0.5 rounded-full bg-gradient-to-tr from-amber-400 via-pink-500 to-purple-600">
            <SophieAvatar className="w-14 h-14" />
          </div>
          <div className="flex-1 grid grid-cols-3 text-center bg-white/90 rounded-xl p-2 border border-slate-200/80">
            <div>
              <div className="font-heading font-extrabold text-xs text-slate-900">0</div>
              <div className="text-[9px] font-bold text-slate-500">Posts</div>
            </div>
            <div>
              <div className="font-heading font-extrabold text-xs text-slate-900">3</div>
              <div className="text-[9px] font-bold text-slate-500">Followers</div>
            </div>
            <div>
              <div className="font-heading font-extrabold text-xs text-slate-900">850</div>
              <div className="text-[9px] font-bold text-slate-500">Following</div>
            </div>
          </div>
        </div>

        <div className="bg-white/90 rounded-xl p-2.5 border border-slate-200/80 text-[11px] space-y-1">
          <div className="font-extrabold text-slate-800">Sophie • Year 9</div>
          <div className="text-slate-600 font-semibold">
            Love music, Roblox &amp; meeting new people! DM me
          </div>
          <div className="pt-1 border-t border-slate-100 flex items-center justify-between text-[10px] font-extrabold text-rose-600">
            <span>Posts: 0 Photos</span>
            <span>Account Created: Yesterday</span>
          </div>
        </div>

        {/* 4 Radar Hotspot Targets */}
        {PROFILE_CLUES.map((clue) => {
          const discovered = foundClues.includes(clue.id);
          return (
            <button
              key={clue.id}
              type="button"
              onClick={() => handleHotspotTap(clue)}
              style={{ left: `${clue.x}%`, top: `${clue.y}%` }}
              className="absolute -translate-x-1/2 -translate-y-1/2 z-10 group cursor-pointer"
              aria-label={`Inspect ${clue.label}`}
            >
              <span
                className={`block w-8 h-8 rounded-full border-2 flex items-center justify-center transition ${
                  discovered
                    ? 'bg-emerald-500/90 border-white text-white shadow-md'
                    : 'bg-rose-500/25 border-rose-500 text-rose-700 animate-ping-slow'
                }`}
              >
                {discovered ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : (
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-600" />
                )}
              </span>
            </button>
          );
        })}

        {/* Realistic 3D Optical Magnifying Glass Overlay */}
        <div
          style={{
            left: `${lensPos.x}%`,
            top: `${lensPos.y}%`,
            transform: 'translate(-38%, -38%)',
          }}
          className="pointer-events-none absolute z-20 transition-transform duration-75"
        >
          <svg
            viewBox="0 0 120 120"
            className="w-28 h-28 overflow-visible"
            aria-hidden="true"
          >
            <defs>
              <filter id="magRealisticShadow" x="-25%" y="-25%" width="160%" height="160%">
                <feDropShadow
                  dx="3"
                  dy="6"
                  stdDeviation="3.5"
                  floodColor="#0F172A"
                  floodOpacity="0.34"
                />
              </filter>
              <linearGradient id="magChromeBezel" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#FFFFFF" />
                <stop offset="24%" stopColor="#CBD5E1" />
                <stop offset="50%" stopColor="#64748B" />
                <stop offset="76%" stopColor="#E2E8F0" />
                <stop offset="100%" stopColor="#334155" />
              </linearGradient>
              <linearGradient id="magInnerBevel" x1="100%" y1="100%" x2="0%" y2="0%">
                <stop offset="0%" stopColor="#F8FAFC" />
                <stop offset="50%" stopColor="#475569" />
                <stop offset="100%" stopColor="#1E293B" />
              </linearGradient>
              <radialGradient id="magOpticalGlass" cx="36%" cy="32%" r="68%">
                <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.38" />
                <stop offset="55%" stopColor="#E0F2FE" stopOpacity="0.14" />
                <stop offset="88%" stopColor="#7DD3FC" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#38BDF8" stopOpacity="0.34" />
              </radialGradient>
              <linearGradient id="magFerruleCollar" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#475569" />
                <stop offset="35%" stopColor="#F8FAFC" />
                <stop offset="70%" stopColor="#94A3B8" />
                <stop offset="100%" stopColor="#1E293B" />
              </linearGradient>
              <linearGradient id="magSculptedHandle" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#1E1B4B" />
                <stop offset="32%" stopColor="#4338CA" />
                <stop offset="65%" stopColor="#1E293B" />
                <stop offset="100%" stopColor="#0F172A" />
              </linearGradient>
            </defs>

            <g filter="url(#magRealisticShadow)">
              {/* Angled Metallic Collar & Sculpted Ergonomic Handle */}
              <g transform="rotate(-45 45 45)">
                {/* Machined Chrome Ferrule Neck */}
                <rect
                  x="40.5"
                  y="78"
                  width="9"
                  height="8.5"
                  rx="1.5"
                  fill="url(#magFerruleCollar)"
                  stroke="#334155"
                  strokeWidth="0.8"
                />
                <line
                  x1="40.5"
                  y1="81"
                  x2="49.5"
                  y2="81"
                  stroke="#1E293B"
                  strokeOpacity="0.45"
                  strokeWidth="0.9"
                />
                <line
                  x1="40.5"
                  y1="83.5"
                  x2="49.5"
                  y2="83.5"
                  stroke="#1E293B"
                  strokeOpacity="0.45"
                  strokeWidth="0.9"
                />

                {/* Contoured Ergonomic Grip */}
                <path
                  d="M39.5 86.5 L50.5 86.5 L52 115 C52 119.5 48.8 122.5 45 122.5 C41.2 122.5 38 119.5 38 115 Z"
                  fill="url(#magSculptedHandle)"
                  stroke="#0F172A"
                  strokeWidth="1"
                />
                {/* Specular Gloss Ridge Along Handle */}
                <path
                  d="M42.2 89 L43.4 89 L42.8 116 L41.5 116 Z"
                  fill="#FFFFFF"
                  fillOpacity="0.28"
                />
                {/* Polished Chrome End-Cap Ring */}
                <rect
                  x="38.5"
                  y="114.5"
                  width="13"
                  height="3"
                  rx="1.5"
                  fill="url(#magFerruleCollar)"
                />
              </g>

              {/* Convex Optical Glass Lens */}
              <circle cx="45" cy="45" r="31.5" fill="url(#magOpticalGlass)" />

              {/* Curved Upper-Left Specular Glass Reflection */}
              <path
                d="M22.5 33.5 A24.5 24.5 0 0 1 51.5 21.2"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="3.4"
                strokeLinecap="round"
                strokeOpacity="0.82"
              />
              <circle cx="56.5" cy="24.2" r="1.7" fill="#FFFFFF" fillOpacity="0.85" />

              {/* Subtle Lower-Right Edge Caustic Bounce */}
              <path
                d="M58.5 64.5 A24.5 24.5 0 0 0 67.2 51.5"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeOpacity="0.5"
              />

              {/* Subtle Precision Reticle Ring */}
              <circle
                cx="45"
                cy="45"
                r="6.5"
                fill="none"
                stroke="#7C4DFF"
                strokeOpacity="0.35"
                strokeWidth="1"
                strokeDasharray="2 2"
              />

              {/* Inner Bevel & Outer Brushed Chrome Metallic Frame */}
              <circle
                cx="45"
                cy="45"
                r="31.8"
                fill="none"
                stroke="url(#magInnerBevel)"
                strokeWidth="2.2"
              />
              <circle
                cx="45"
                cy="45"
                r="34.8"
                fill="none"
                stroke="url(#magChromeBezel)"
                strokeWidth="5.2"
              />
              <circle
                cx="45"
                cy="45"
                r="37.4"
                fill="none"
                stroke="#1E293B"
                strokeOpacity="0.55"
                strokeWidth="0.9"
              />
            </g>
          </svg>
        </div>
      </div>

      {/* Animated Forensic Evidence Card */}
      {activeClue ? (
        <div className="rounded-2xl bg-slate-900 text-white p-3.5 border border-purple-400/40 space-y-1.5 animate-fade-in">
          <div className="flex items-center justify-between">
            <span className="px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-300 border border-rose-500/40 font-mono text-[10px] font-extrabold">
              {activeClue.badgeText}
            </span>
            <span className="text-[11px] font-extrabold text-amber-300">
              +{activeClue.xp} XP
            </span>
          </div>
          <div className="font-heading font-extrabold text-xs text-white">
            {activeClue.title}
          </div>
          <p className="text-[11px] text-slate-300 font-semibold leading-relaxed">
            {activeClue.detail}
          </p>
        </div>
      ) : (
        <div className="rounded-2xl bg-purple-50 border border-purple-200 p-3 text-[11px] font-bold text-[#7C4DFF] text-center">
          Move the magnifying glass over any pulsing red circle to inspect clues!
        </div>
      )}

      {/* Continue Button */}
      <button
        type="button"
        onClick={onComplete}
        className={`w-full py-3 px-4 rounded-2xl font-heading font-extrabold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer ${
          allFound
            ? 'bg-[#4CAF50] hover:bg-[#43A047] text-white shadow-[0_4px_0_#2E7D32]'
            : 'bg-slate-800 hover:bg-slate-900 text-white shadow-[0_4px_0_#0F172A]'
        }`}
      >
        <span>
          {allFound
            ? 'All 4 Clues Found! Continue to Reply'
            : `Continue to Reply (${foundClues.length}/4 Clues Found)`}
        </span>
        <ChevronRight className="w-4 h-4" />
      </button>
    </div>
  );
}

/**
 * ============================================================================
 * 6. 3D BADGE SPOTLIGHT CELEBRATION OVERLAY (OPTION 3.4)
 * ============================================================================
 */
function BadgeSpotlightOverlay({ badge, onClose }) {
  if (!badge) return null;
  return (
    <div className="absolute inset-0 z-40 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-5 animate-fade-in">
      <div className="w-full max-w-[320px] bg-white rounded-3xl p-5 text-center shadow-2xl border-2 border-amber-300 space-y-3">
        <div className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold uppercase tracking-wider">
          <Sparkles className="w-3.5 h-3.5 text-amber-600" />
          <span>Badge Unlocked!</span>
        </div>

        <div
          className={`mx-auto w-20 h-20 rounded-3xl bg-gradient-to-br ${badge.color} flex items-center justify-center shadow-lg ring-4 ring-amber-200 animate-bounce`}
        >
          <Award className="w-11 h-11 text-white" />
        </div>

        <div>
          <h3 className="font-heading font-extrabold text-lg text-slate-900">
            {badge.title}
          </h3>
          <p className="text-xs font-bold text-slate-600 mt-1">{badge.description}</p>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 px-4 rounded-2xl bg-[#7C4DFF] hover:bg-indigo-600 text-white font-heading font-extrabold text-xs shadow-[0_4px_0_#4C1D95] transition cursor-pointer"
        >
          Awesome! Keep Going
        </button>
      </div>
    </div>
  );
}

/**
 * ============================================================================
 * 7. MAIN DIGITAL LIFE CHALLENGE - LEVEL 1 APPLICATION
 * ============================================================================
 */
function formatDeviceTime() {
  try {
    return new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    const now = new Date();
    const h = String(now.getHours()).padStart(2, '0');
    const m = String(now.getMinutes()).padStart(2, '0');
    return `${h}:${m}`;
  }
}

export default function App() {
  useEffect(() => {
    const linkId = 'dlc-level1-fonts';
    if (!document.getElementById(linkId)) {
      const link = document.createElement('link');
      link.id = linkId;
      link.rel = 'stylesheet';
      link.href =
        'https://fonts.googleapis.com/css2?family=Nunito:wght@500;600;700;800&family=Poppins:wght@600;700;800&display=swap';
      document.head.appendChild(link);
    }
  }, []);

  // Live Device Clock (Time only, no date)
  const [deviceTime, setDeviceTime] = useState(() => formatDeviceTime());
  useEffect(() => {
    const interval = setInterval(() => {
      setDeviceTime(formatDeviceTime());
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const voice = useDualVoiceEngine();

  // Screens: 'welcome' | 'title' | 'avatar' | 'bedroom' | 'notification' | 'investigation' | 'chat' | 'quiz' | 'results'
  const [screen, setScreen] = useState('welcome');
  const [zoomingIntoPhone, setZoomingIntoPhone] = useState(false);

  // Editable Student / Character Name (Starts blank on Page 1)
  const [playerName, setPlayerName] = useState('');
  const activeName = playerName.trim() || 'Mia';
  const personalize = useCallback(
    (text) => (typeof text === 'string' ? text.replace(/\bMia\b/g, activeName) : text),
    [activeName]
  );

  // Rich Avatar Customisation State
  const [miaConfig, setMiaConfig] = useState({
    skinTone: '#FDE0C8',
    hairColor: '#3B2314',
    hairStyle: 'long',
    eyeColor: '#2563EB',
    outfitStyle: 'hoodie',
    outfitColor: '#7C4DFF',
    accessory: 'headphones',
  });

  // Classic Health-Bar Scoreboard Metrics (0 XP, 100% Safety Shield)
  const [xp, setXp] = useState(0);
  const [safetyScore, setSafetyScore] = useState(100);
  const animatedXp = useAnimatedNumber(xp);
  const animatedSafety = useAnimatedNumber(safetyScore);

  // Multi-Burst Floating Score Badges & Screen-Edge Shield Damage Pulse
  const [scoreBursts, setScoreBursts] = useState([]);
  const [shieldAlertActive, setShieldAlertActive] = useState(false);

  // Badges & Modal States
  const [unlockedBadges, setUnlockedBadges] = useState([]);
  const [spotlightBadge, setSpotlightBadge] = useState(null);
  const [showVoiceModal, setShowVoiceModal] = useState(false);
  const [phoneScale, setPhoneScale] = useState(1);

  useEffect(() => {
    const updateScale = () => {
      const availableW = document.documentElement.clientWidth - 32;
      const availableH = document.documentElement.clientHeight - 32;
      setPhoneScale(Math.min(1, availableH / 820, availableW / 430));
    };
    updateScale();
    window.addEventListener('resize', updateScale);
    return () => window.removeEventListener('resize', updateScale);
  }, []);

  // Profile Investigation, Chat Escalation & Quiz States
  const [foundClues, setFoundClues] = useState([]);
  const [chatNodeId, setChatNodeId] = useState('stage1_school');
  const [chatHistory, setChatHistory] = useState([]);
  const [isSophieTyping, setIsSophieTyping] = useState(false);
  const [chatFeedback, setChatFeedback] = useState('');
  const [chatOutcome, setChatOutcome] = useState(null);
  const chatEndRef = useRef(null);

  const [quizIndex, setQuizIndex] = useState(0);
  const [selectedQuizOption, setSelectedQuizOption] = useState(null);
  const [quizCorrectCount, setQuizCorrectCount] = useState(0);

  // Track last name narrated on the Welcome screen so it reads automatically after typing
  const lastWelcomedNameRef = useRef('');
  const hasTypedWelcomeNameRef = useRef(false);

  const speakWelcomeIntro = useCallback(
    (nameToSpeak) => {
      const cleanName = (nameToSpeak || '').trim();
      lastWelcomedNameRef.current = cleanName;
      const greeting = cleanName ? `Welcome ${cleanName} to` : 'Welcome to';
      voice.speak(
        `${greeting} the IBelong in Computer Science interactive series for Year 9 students! Develop essential cybersecurity awareness by spotting social engineering, protecting your personal information, avoiding online scams, guarding your privacy, and earning cyber-safety badges as you make smart choices online. Tap Continue to Level 1 when you are ready!`,
        'narrator'
      );
    },
    [voice]
  );

  // Automatically read the first welcome page shortly after the student writes their name
  useEffect(() => {
    if (screen !== 'welcome' || !hasTypedWelcomeNameRef.current) return;
    const trimmed = playerName.trim();
    if (!trimmed) return;

    const timer = setTimeout(() => {
      if (lastWelcomedNameRef.current !== trimmed) {
        speakWelcomeIntro(trimmed);
      }
    }, 800);

    return () => clearTimeout(timer);
  }, [screen, playerName, speakWelcomeIntro]);

  // Auto-scroll chat messages smoothly
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatHistory, isSophieTyping]);

  // Spawn multi-burst floating score badges across the screen whenever points change
  const triggerScoreBursts = useCallback(({ xpDelta = 0, safetyDelta = 0 }) => {
    const now = Date.now();
    const templates = [];

    if (xpDelta !== 0) {
      const sign = xpDelta > 0 ? '+' : '';
      const style =
        xpDelta > 0
          ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-white border-amber-200'
          : 'bg-gradient-to-r from-rose-500 to-red-600 text-white border-rose-300';
      templates.push({ text: `${sign}${xpDelta} XP`, color: style });
      templates.push({ text: `${sign}${xpDelta}`, color: style });
    }

    if (safetyDelta !== 0) {
      const sign = safetyDelta > 0 ? '+' : '';
      const style =
        safetyDelta > 0
          ? 'bg-gradient-to-r from-emerald-400 to-teal-500 text-white border-emerald-200'
          : 'bg-gradient-to-r from-rose-500 to-red-600 text-white border-rose-300';
      templates.push({ text: `${sign}${safetyDelta}% Shield`, color: style });
      templates.push({ text: `${sign}${safetyDelta}%`, color: style });
    }

    if (templates.length === 0) return;

    // Scatter 6 floating badges across the screen with staggered timing and drift
    const scatterSlots = [
      { left: '20%', top: '34%', driftX: -22, tilt: -8, scale: 1.08, delay: 0 },
      { left: '76%', top: '30%', driftX: 24, tilt: 7, scale: 1.05, delay: 60 },
      { left: '48%', top: '44%', driftX: -12, tilt: -4, scale: 1.14, delay: 110 },
      { left: '26%', top: '56%', driftX: -26, tilt: 9, scale: 0.96, delay: 160 },
      { left: '72%', top: '52%', driftX: 20, tilt: -7, scale: 1.02, delay: 210 },
      { left: '52%', top: '62%', driftX: 14, tilt: 6, scale: 0.95, delay: 260 },
    ];

    const items = scatterSlots.map((slot, idx) => {
      const tpl = templates[idx % templates.length];
      return {
        id: `${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        text: tpl.text,
        color: tpl.color,
        ...slot,
      };
    });

    setScoreBursts((prev) => [...prev, ...items]);
    setTimeout(() => {
      const ids = new Set(items.map((i) => i.id));
      setScoreBursts((prev) => prev.filter((b) => !ids.has(b.id)));
    }, 1750);
  }, []);

  const applyScoreChange = useCallback(
    ({ xpDelta = 0, safetyDelta = 0 }) => {
      if (xpDelta !== 0) setXp((prev) => Math.max(0, prev + xpDelta));

      let effectiveSafetyDelta = 0;
      if (safetyDelta < 0) {
        effectiveSafetyDelta = safetyDelta;
        setSafetyScore((prev) => Math.max(0, prev + safetyDelta));
        setShieldAlertActive(true);
        setTimeout(() => setShieldAlertActive(false), 1100);
      } else if (safetyDelta > 0 && safetyScore < 100) {
        effectiveSafetyDelta = Math.min(100 - safetyScore, safetyDelta);
        setSafetyScore((prev) => Math.min(100, prev + safetyDelta));
      }

      if (xpDelta < 0 || effectiveSafetyDelta < 0) {
        voice.playScoreSfx(false);
      } else if (xpDelta > 0 || effectiveSafetyDelta > 0) {
        voice.playScoreSfx(true);
      }

      triggerScoreBursts({ xpDelta, safetyDelta: effectiveSafetyDelta });
    },
    [safetyScore, triggerScoreBursts, voice]
  );

  const awardBadge = useCallback((badgeId) => {
    const badgeObj = BADGES[badgeId];
    if (!badgeObj) return;
    setUnlockedBadges((prev) => {
      if (prev.includes(badgeId)) return prev;
      setSpotlightBadge(badgeObj);
      return [...prev, badgeId];
    });
  }, []);

  // Exact narration builders shared between live playback and background pre-fetching
  const getScreenNarration = useCallback(
    (targetScreen) => {
      if (targetScreen === 'title') {
        return `Welcome ${activeName}! Level 1: The New Follower. ${activeName} just received an Instagram follow request from sophie_x14. Customise your character and spot red flags to stay safe online! Your Mission: Inspect suspicious profile clues, spot social engineering tactics, and protect personal information. Tap Start Level 1 to begin!`;
      }
      if (targetScreen === 'avatar') {
        return `Customise ${activeName}’s avatar! Choose skin tone, hair style, outfit, and accessories, then tap Continue to Story.`;
      }
      if (targetScreen === 'bedroom') {
        return `${activeName} is sitting at her wooden desk beside the window when a new Instagram follow request lights up on her phone from sophie_x14. Tap the phone or notification to open it!`;
      }
      if (targetScreen === 'notification') {
        return `Sophie_x14 wants to follow ${activeName} on Instagram. Use the magnifying glass to inspect Sophie’s profile first, or choose how to respond!`;
      }
      if (targetScreen === 'investigation') {
        return 'Drag the magnifying glass or tap the pulsing spots on Sophie’s Instagram profile to uncover clues!';
      }
      return '';
    },
    [activeName]
  );

  const buildQuizQuestionNarration = useCallback(
    (qIndex) => {
      const q = REFLECTION_QUIZ[qIndex];
      if (!q) return '';
      return personalize(
        `Question ${qIndex + 1}: ${q.question} ${q.options
          .map((opt) => `${opt.letter}: ${opt.text}`)
          .join('. ')}`
      );
    },
    [personalize]
  );

  // Narrate current screen cleanly when screen changes
  useEffect(() => {
    const line = getScreenNarration(screen);
    if (line) {
      voice.speak(line, 'narrator');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen]);

  // Smart "Next-Step" Background Pre-Fetching across setup, investigation, chat & quiz
  useEffect(() => {
    if (voice.muted) return;

    const timer = setTimeout(() => {
      if (screen === 'welcome') {
        voice.prefetch(getScreenNarration('title'), 'narrator');
        voice.prefetch(getScreenNarration('avatar'), 'narrator');
      } else if (screen === 'title') {
        voice.prefetch(getScreenNarration('avatar'), 'narrator');
        voice.prefetch(getScreenNarration('bedroom'), 'narrator');
      } else if (screen === 'avatar') {
        voice.prefetch(getScreenNarration('bedroom'), 'narrator');
        voice.prefetch(getScreenNarration('notification'), 'narrator');
      } else if (screen === 'bedroom') {
        voice.prefetch(getScreenNarration('notification'), 'narrator');
        voice.prefetch(getScreenNarration('investigation'), 'narrator');
      } else if (screen === 'notification') {
        voice.prefetch(getScreenNarration('investigation'), 'narrator');
        voice.prefetch(personalize(CHAT_NODES.stage1_school.sophieMsg), 'sender');
      } else if (screen === 'investigation') {
        PROFILE_CLUES.forEach((clue) => {
          voice.prefetch(`${clue.title}. ${clue.detail}`, 'narrator');
        });
        voice.prefetch(personalize(CHAT_NODES.stage1_school.sophieMsg), 'sender');
      } else if (screen === 'chat') {
        const node = CHAT_NODES[chatNodeId];
        if (node) {
          node.choices.forEach((choice) => {
            const replyText = personalize(
              choice.sophieReply ||
                (choice.nextNode ? CHAT_NODES[choice.nextNode]?.sophieMsg : '') ||
                ''
            );
            if (replyText) {
              voice.prefetch(replyText, 'sender');
            }
          });
        }
        if (chatNodeId === 'stage3_phone') {
          voice.prefetch(
            `Great job! ${activeName} protected her personal details, blocked the suspicious account, and stayed safe.`,
            'narrator'
          );
          voice.prefetch(
            'Uh oh! Sharing your private phone number with a stranger puts your safety at risk. Let’s review what happened in the reflection quiz!',
            'narrator'
          );
          voice.prefetch(buildQuizQuestionNarration(0), 'narrator');
        }
      } else if (screen === 'quiz') {
        const q = REFLECTION_QUIZ[quizIndex];
        if (q) {
          q.options.forEach((opt) => {
            const prefix = opt.correct ? 'Correct!' : 'Not quite.';
            voice.prefetch(`${prefix} ${personalize(opt.explanation)}`, 'narrator');
          });
        }
        if (quizIndex + 1 < REFLECTION_QUIZ.length) {
          voice.prefetch(buildQuizQuestionNarration(quizIndex + 1), 'narrator');
        }
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [
    screen,
    activeName,
    chatNodeId,
    quizIndex,
    voice,
    personalize,
    getScreenNarration,
    buildQuizQuestionNarration,
  ]);

  const handleEnterPhoneFromBedroom = () => {
    setZoomingIntoPhone(true);
    setTimeout(() => {
      setZoomingIntoPhone(false);
      setScreen('notification');
    }, 380);
  };

  const handleDiscoverClue = (clue) => {
    setFoundClues((prev) => {
      if (prev.includes(clue.id)) return prev;
      const next = [...prev, clue.id];
      applyScoreChange({ xpDelta: clue.xp, safetyDelta: 5 });
      voice.speak(`${clue.title}. ${clue.detail}`, 'narrator');
      if (next.length === PROFILE_CLUES.length) {
        awardBadge('digital_detective');
      }
      return next;
    });
  };

  const startChatNode = useCallback(
    (nodeId) => {
      const node = CHAT_NODES[nodeId];
      if (!node) return;
      setChatNodeId(nodeId);
      setIsSophieTyping(true);
      setTimeout(() => {
        setIsSophieTyping(false);
        const text = personalize(node.sophieMsg);
        setChatHistory((prev) => [
          ...prev,
          {
            id: `sophie-${nodeId}-${Date.now()}`,
            from: 'sophie',
            text,
            time: '9:42 PM',
          },
        ]);
        voice.speak(text, 'sender');
      }, 650);
    },
    [personalize, voice]
  );

  const openChatStage = (introNote = '') => {
    setScreen('chat');
    setChatHistory([]);
    setChatOutcome(null);
    setChatFeedback(introNote);
    startChatNode('stage1_school');
  };

  const handleChatChoice = (choice) => {
    const msgId = `mia-${Date.now()}`;
    setChatHistory((prev) => [
      ...prev,
      {
        id: msgId,
        from: 'mia',
        text: personalize(choice.miaReply),
        time: '9:43 PM',
        receipt: '✓ Delivered',
      },
    ]);

    setTimeout(() => {
      setChatHistory((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, receipt: '✓✓ Seen' } : m))
      );
    }, 650);

    applyScoreChange({
      xpDelta: choice.xpDelta,
      safetyDelta: choice.safetyDelta,
    });

    if (choice.feedback) {
      setChatFeedback(personalize(choice.feedback));
    }

    if (choice.unlockBadge) {
      awardBadge(choice.unlockBadge);
    }

    if (choice.nextNode) {
      setChatNodeId(choice.nextNode);
      setIsSophieTyping(true);
      setTimeout(() => {
        setIsSophieTyping(false);
        const replyText = personalize(
          choice.sophieReply || CHAT_NODES[choice.nextNode]?.sophieMsg || ''
        );
        setChatHistory((prev) => [
          ...prev,
          {
            id: `sophie-${choice.nextNode}-${Date.now()}`,
            from: 'sophie',
            text: replyText,
            time: '9:43 PM',
          },
        ]);
        voice.speak(replyText, 'sender');
      }, 650);
    } else if (choice.outcome) {
      setIsSophieTyping(true);
      setTimeout(() => {
        setIsSophieTyping(false);
        const finalReply = personalize(choice.sophieReply || '');
        if (finalReply) {
          setChatHistory((prev) => [
            ...prev,
            {
              id: `sophie-final-${Date.now()}`,
              from: 'sophie',
              text: finalReply,
              time: '9:44 PM',
            },
          ]);
          voice.speak(finalReply, 'sender');
        }
        setTimeout(() => {
          setChatOutcome(choice.outcome);
          if (choice.outcome === 'safe_end') {
            awardBadge('privacy_protector');
            voice.speak(
              `Great job! ${activeName} protected her personal details, blocked the suspicious account, and stayed safe.`,
              'narrator'
            );
          } else {
            voice.speak(
              'Uh oh! Sharing your private phone number with a stranger puts your safety at risk. Let’s review what happened in the reflection quiz!',
              'narrator'
            );
          }
        }, 1600);
      }, 650);
    }
  };

  const speakQuizQuestionAndOptions = useCallback(
    (qIndex) => {
      const fullNarration = buildQuizQuestionNarration(qIndex);
      if (!fullNarration) return;
      voice.speak(fullNarration, 'narrator');
    },
    [buildQuizQuestionNarration, voice]
  );

  const handleStartQuiz = () => {
    setScreen('quiz');
    setQuizIndex(0);
    setSelectedQuizOption(null);
    setQuizCorrectCount(0);
    setTimeout(() => speakQuizQuestionAndOptions(0), 250);
  };

  const handleSelectQuizOption = (opt) => {
    if (selectedQuizOption) return;
    setSelectedQuizOption(opt.id);
    if (opt.correct) {
      setQuizCorrectCount((c) => c + 1);
      applyScoreChange({ xpDelta: 15, safetyDelta: 10 });
      voice.speak(`Correct! ${personalize(opt.explanation)}`, 'narrator');
    } else {
      voice.speak(`Not quite. ${personalize(opt.explanation)}`, 'narrator');
    }
  };

  const handleNextQuizQuestion = () => {
    if (quizIndex + 1 < REFLECTION_QUIZ.length) {
      const nextIdx = quizIndex + 1;
      setQuizIndex(nextIdx);
      setSelectedQuizOption(null);
      speakQuizQuestionAndOptions(nextIdx);
    } else {
      if (safetyScore >= 85) {
        awardBadge('security_champion');
      }
      setScreen('results');
      voice.speak(
        `Level 1 complete! ${activeName} finished with ${xp} XP and a ${safetyScore} percent safety shield.`,
        'narrator'
      );
    }
  };

  const handleRestartGame = () => {
    voice.stop();
    setScreen('welcome');
    setPlayerName('');
    lastWelcomedNameRef.current = '';
    hasTypedWelcomeNameRef.current = false;
    setZoomingIntoPhone(false);
    setXp(0);
    setSafetyScore(100);
    setUnlockedBadges([]);
    setSpotlightBadge(null);
    setFoundClues([]);
    setChatHistory([]);
    setChatFeedback('');
    setChatOutcome(null);
    setQuizIndex(0);
    setSelectedQuizOption(null);
    setQuizCorrectCount(0);
  };

  const currentChatNode = CHAT_NODES[chatNodeId];
  const currentQuestion = REFLECTION_QUIZ[quizIndex];

  return (
    <div
      className="min-h-screen w-full bg-gradient-to-br from-indigo-100 via-purple-50 to-sky-100 flex items-center justify-center p-2 sm:p-4"
      style={{ fontFamily: "'Nunito', sans-serif" }}
    >
      <style>{`
        h1, h2, h3, .font-heading { font-family: 'Poppins', sans-serif; }
        @keyframes floatBurst {
          0% {
            opacity: 0;
            transform: translate(-50%, 14px) scale(0.6) rotate(var(--tilt, 0deg));
          }
          18% {
            opacity: 1;
            transform: translate(calc(-50% + var(--drift-x, 0px) * 0.35), -14px) scale(var(--burst-scale, 1.08)) rotate(var(--tilt, 0deg));
          }
          75% {
            opacity: 0.95;
            transform: translate(calc(-50% + var(--drift-x, 0px) * 0.85), -82px) scale(1) rotate(calc(var(--tilt, 0deg) * 0.5));
          }
          100% {
            opacity: 0;
            transform: translate(calc(-50% + var(--drift-x, 0px)), -124px) scale(0.88) rotate(0deg);
          }
        }
        .animate-float-burst { animation: floatBurst 1.45s cubic-bezier(0.22, 1, 0.36, 1) both; }
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(6px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .animate-fade-in { animation: fadeIn 0.28s ease-out forwards; }
        @keyframes pingSlow {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(1.16); }
        }
        .animate-ping-slow { animation: pingSlow 1.6s ease-in-out infinite; }
        @keyframes cloudDriftSlow {
          0%, 100% { transform: translateX(0px); }
          50% { transform: translateX(26px); }
        }
        .animate-cloud-slow { animation: cloudDriftSlow 9s ease-in-out infinite; }
        @keyframes cloudDriftFast {
          0%, 100% { transform: translateX(0px); }
          50% { transform: translateX(-22px); }
        }
        .animate-cloud-fast { animation: cloudDriftFast 7s ease-in-out infinite; }
        @keyframes studentBlink {
          0%, 44%, 48%, 92%, 96%, 100% { transform: scaleY(1); }
          46%, 94% { transform: scaleY(0.12); }
        }
        .animate-student-blink { animation: studentBlink 4.2s ease-in-out infinite; }
        @keyframes screenGlow {
          0%, 100% { opacity: 0.55; }
          50% { opacity: 1; }
        }
        .animate-screen-glow { animation: screenGlow 2.4s ease-in-out infinite; }
        @keyframes cursorBlink {
          0%, 49% { opacity: 1; }
          50%, 100% { opacity: 0; }
        }
        .animate-cursor-blink { animation: cursorBlink 0.9s steps(1) infinite; }
        @keyframes phoneVibrate {
          0%, 60%, 100% { transform: rotate(0deg) translateX(0px); }
          64% { transform: rotate(-3.5deg) translateX(-1.5px); }
          68% { transform: rotate(3.5deg) translateX(1.5px); }
          72% { transform: rotate(-3deg) translateX(-1px); }
          76% { transform: rotate(3deg) translateX(1px); }
          80% { transform: rotate(0deg) translateX(0px); }
        }
        .animate-phone-vibrate { animation: phoneVibrate 2s ease-in-out infinite; }
        @keyframes msgRipple {
          0% { opacity: 0.85; transform: scale(0.96); }
          100% { opacity: 0; transform: scale(1.16); }
        }
        .animate-msg-ripple { animation: msgRipple 1.6s ease-out infinite; }
      `}</style>

      {/* ====================================================================
          CENTERED SMARTPHONE DEVICE BEZEL FRAME
         ==================================================================== */}
      <div style={{ width: 430 * phoneScale, height: 820 * phoneScale }}>
      <div
        className="relative w-[430px] h-[820px] bg-slate-950 rounded-[44px] p-2.5 shadow-[0_24px_60px_rgba(30,27,75,0.35)] border-[3px] border-slate-800 flex flex-col overflow-hidden"
        style={{ transform: `scale(${phoneScale})`, transformOrigin: 'top left' }}
      >
        {/* Red Screen-Edge Shield Damage Pulse Alert */}
        {shieldAlertActive && (
          <div className="pointer-events-none absolute inset-0 z-30 rounded-[40px] ring-4 ring-inset ring-rose-500 animate-pulse" />
        )}

        {/* Full-Screen Multi-Burst Floating Score Badges Overlay */}
        {scoreBursts.length > 0 && (
          <div className="pointer-events-none absolute inset-0 z-40 overflow-hidden rounded-[40px]">
            {scoreBursts.map((b) => (
              <span
                key={b.id}
                style={{
                  left: b.left,
                  top: b.top,
                  animationDelay: `${b.delay}ms`,
                  '--drift-x': `${b.driftX}px`,
                  '--tilt': `${b.tilt}deg`,
                  '--burst-scale': b.scale,
                }}
                className={`absolute px-2.5 py-1 rounded-full border text-xs font-heading font-extrabold shadow-lg whitespace-nowrap animate-float-burst ${b.color}`}
              >
                {b.text}
              </span>
            ))}
          </div>
        )}

        {/* 3D Badge Spotlight Overlay */}
        <BadgeSpotlightOverlay
          badge={spotlightBadge}
          onClose={() => setSpotlightBadge(null)}
        />

        {/* Voice Settings & Dual-Voice Selector Modal */}
        {showVoiceModal && (
          <div className="absolute inset-0 z-50 bg-slate-950/85 backdrop-blur-xs p-4 flex items-center justify-center animate-fade-in">
            <div className="w-full bg-white rounded-3xl p-4 shadow-2xl border border-purple-200 space-y-3.5 text-slate-800">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <div className="flex items-center gap-1.5">
                  <Sliders className="w-4 h-4 text-[#7C4DFF]" />
                  <h3 className="font-heading font-extrabold text-sm text-slate-900">
                    Choose Game Voices
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowVoiceModal(false)}
                  className="p-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Story Narrator Selector */}
              <div className="space-y-1">
                <label className="text-[11px] font-extrabold text-[#7C4DFF] flex items-center gap-1">
                  <Radio className="w-3.5 h-3.5" />
                  <span>1. Story Narrator (Guide):</span>
                </label>
                <div className="flex gap-1.5">
                  <select
                    value={`${voice.narratorVoice.engine}:${voice.narratorVoice.id}`}
                    onChange={(e) => {
                      const [engine, ...rest] = e.target.value.split(':');
                      const id = rest.join(':');
                      if (engine === 'studio') {
                        const found = STUDIO_VOICES.find((v) => v.id === id);
                        voice.setNarratorVoice({
                          engine: 'studio',
                          id,
                          name: `${found?.id || id} (Studio AI)`,
                        });
                      } else {
                        const bv = voice.browserVoices.find((v) => v.voiceURI === id);
                        voice.setNarratorVoice({
                          engine: 'browser',
                          id,
                          name: `${bv?.name || 'Browser'} (Local)`,
                        });
                      }
                    }}
                    className="flex-1 min-w-0 text-xs font-bold bg-purple-50 border border-purple-200 rounded-xl px-2.5 py-2 text-slate-800 focus:outline-none"
                  >
                    <optgroup label="Studio AI Voices (Natural Human Speech)">
                      {STUDIO_VOICES.map((v) => (
                        <option key={`n-st-${v.id}`} value={`studio:${v.id}`}>
                          {v.label}
                        </option>
                      ))}
                    </optgroup>
                    {voice.browserVoices.length > 0 && (
                      <optgroup label="Browser Local Voices (Instant Offline)">
                        {voice.browserVoices.map((bv) => (
                          <option key={`n-br-${bv.voiceURI}`} value={`browser:${bv.voiceURI}`}>
                            {bv.name} ({bv.lang})
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      voice.speak(
                        `Hi ${activeName}! Remember: think before you share!`,
                        'narrator'
                      )
                    }
                    className="shrink-0 px-3 py-2 rounded-xl bg-[#7C4DFF] text-white text-xs font-extrabold cursor-pointer"
                  >
                    Test
                  </button>
                </div>
              </div>

              {/* Message Sender Selector */}
              <div className="space-y-1">
                <label className="text-[11px] font-extrabold text-sky-700 flex items-center gap-1">
                  <Laptop className="w-3.5 h-3.5" />
                  <span>2. Message Sender (@sophie_x14):</span>
                </label>
                <div className="flex gap-1.5">
                  <select
                    value={`${voice.senderVoice.engine}:${voice.senderVoice.id}`}
                    onChange={(e) => {
                      const [engine, ...rest] = e.target.value.split(':');
                      const id = rest.join(':');
                      if (engine === 'studio') {
                        const found = STUDIO_VOICES.find((v) => v.id === id);
                        voice.setSenderVoice({
                          engine: 'studio',
                          id,
                          name: `${found?.id || id} (Studio AI)`,
                        });
                      } else {
                        const bv = voice.browserVoices.find((v) => v.voiceURI === id);
                        voice.setSenderVoice({
                          engine: 'browser',
                          id,
                          name: `${bv?.name || 'Browser'} (Local)`,
                        });
                      }
                    }}
                    className="flex-1 min-w-0 text-xs font-bold bg-sky-50 border border-sky-200 rounded-xl px-2.5 py-2 text-slate-800 focus:outline-none"
                  >
                    <optgroup label="Studio AI Voices (Natural Human Speech)">
                      {STUDIO_VOICES.map((v) => (
                        <option key={`s-st-${v.id}`} value={`studio:${v.id}`}>
                          {v.label}
                        </option>
                      ))}
                    </optgroup>
                    {voice.browserVoices.length > 0 && (
                      <optgroup label="Browser Local Voices (Instant Offline)">
                        {voice.browserVoices.map((bv) => (
                          <option key={`s-br-${bv.voiceURI}`} value={`browser:${bv.voiceURI}`}>
                            {bv.name} ({bv.lang})
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      voice.speak(
                        'Heyy! Thanks for chatting, which school do you go to?',
                        'sender'
                      )
                    }
                    className="shrink-0 px-3 py-2 rounded-xl bg-sky-600 text-white text-xs font-extrabold cursor-pointer"
                  >
                    Test
                  </button>
                </div>
              </div>

              <p className="text-[11px] font-bold text-slate-500">
                Tip: Microsoft Edge exposes many more browser voices, including the "Natural" online voices.
              </p>

              <button
                type="button"
                onClick={() => setShowVoiceModal(false)}
                className="w-full py-2.5 rounded-2xl bg-slate-900 text-white font-heading font-extrabold text-xs cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        )}

        {/* ==================================================================
            INNER PHONE SCREEN AREA
           ================================================================== */}
        <div
          className={`flex-1 min-h-0 bg-[#F8F9FC] rounded-[35px] flex flex-col overflow-y-auto transition-transform duration-300 ${
            zoomingIntoPhone ? 'scale-105' : 'scale-100'
          }`}
        >
          {/* Live Device Time Status Bar + Top Controls */}
          <div className="bg-slate-900 text-white px-4 pt-2.5 pb-2 flex items-center justify-between text-[11px] font-extrabold select-none">
            <div className="flex items-center gap-2">
              <span className="tracking-tight text-xs tabular-nums">{deviceTime}</span>
              <button
                type="button"
                onClick={() => setShowVoiceModal(true)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/10 hover:bg-white/20 text-[10px] text-purple-200 transition cursor-pointer"
                title="Change Narrator & Sender Voices"
              >
                <Settings className="w-3 h-3 text-amber-300" />
                <span className="truncate max-w-[95px]">
                  {voice.narratorVoice.id} &amp; {voice.senderVoice.id}
                </span>
              </button>
            </div>

            {/* Dynamic Island Speaker Notch */}
            <div className="hidden sm:block w-16 h-3.5 bg-black rounded-full border border-slate-800" />

            <div className="flex items-center gap-2">
              {/* Mute / Unmute Audio */}
              <button
                type="button"
                onClick={voice.toggleMute}
                className="p-1 rounded-full bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
                title={voice.muted ? 'Unmute Voice' : 'Mute Voice'}
              >
                {voice.isLoadingVoice ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-300" />
                ) : voice.muted ? (
                  <VolumeX className="w-3.5 h-3.5 text-rose-400" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                )}
              </button>

              {/* Cellular, Wi-Fi & Green Battery */}
              <div className="flex items-center gap-1 text-white/90">
                <div className="flex items-end gap-[1.5px] h-2.5">
                  <span className="w-[2px] h-1 bg-white rounded-xs" />
                  <span className="w-[2px] h-1.5 bg-white rounded-xs" />
                  <span className="w-[2px] h-2 bg-white rounded-xs" />
                  <span className="w-[2px] h-2.5 bg-white rounded-xs" />
                </div>
                <Wifi className="w-3.5 h-3.5" />
                <Battery className="w-4 h-4 text-emerald-400" />
              </div>
            </div>
          </div>

          {/* Classic Health-Bar HUD: XP + Safety Shield (Shown during active gameplay) */}
          {screen !== 'welcome' && screen !== 'title' && (
            <div className="relative bg-white border-b border-purple-100 px-3.5 py-2 flex items-center justify-between gap-3 text-[11px] font-extrabold shadow-2xs">
              <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-700 shrink-0">
                <Sparkles className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                <span>{animatedXp} XP</span>
              </div>

              <div className="flex-1 flex items-center gap-2 min-w-0">
                {animatedSafety >= 70 ? (
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : animatedSafety >= 40 ? (
                  <Shield className="w-4 h-4 text-amber-500 shrink-0" />
                ) : (
                  <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
                )}

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between text-[10px] mb-0.5">
                    <span className="text-slate-600">Safety Shield</span>
                    <span
                      className={
                        animatedSafety >= 70
                          ? 'text-emerald-600'
                          : animatedSafety >= 40
                          ? 'text-amber-600'
                          : 'text-rose-600'
                      }
                    >
                      {animatedSafety}%
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                    <div
                      style={{ width: `${animatedSafety}%` }}
                      className={`h-full rounded-full transition-all duration-500 ${
                        animatedSafety >= 70
                          ? 'bg-gradient-to-r from-emerald-400 to-emerald-600'
                          : animatedSafety >= 40
                          ? 'bg-gradient-to-r from-amber-400 to-orange-500'
                          : 'bg-gradient-to-r from-rose-500 to-red-600'
                      }`}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ================================================================
              MAIN SCROLLABLE CONTENT AREA
             ================================================================ */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
            {/* --------------------------------------------------------------
                SCREEN 00: IBELONG IN COMPUTER SCIENCE • YEAR 9 WELCOME PAGE
               -------------------------------------------------------------- */}
            {screen === 'welcome' && (
              <div
                className="min-h-full bg-[#4F46E5] rounded-3xl p-4 sm:p-5 text-white flex flex-col justify-between gap-3.5 shadow-lg relative animate-fade-in"
                style={{
                  background:
                    'linear-gradient(145deg, #4F46E5 0%, #7C4DFF 52%, #0284C7 100%)',
                }}
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/20 border border-white/30 text-[11px] font-extrabold">
                      <Shield className="w-3.5 h-3.5 text-amber-300" />
                      <span>IBelong in Computer Science • Year 9</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => speakWelcomeIntro(playerName)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/20 hover:bg-white/30 text-white text-[10px] font-extrabold shrink-0 cursor-pointer"
                    >
                      <Volume2 className="w-3 h-3 text-amber-300" />
                      <span>Listen</span>
                    </button>
                  </div>

                  <h1 className="font-heading text-2xl font-extrabold leading-tight tracking-tight">
                    Digital Life Challenge
                  </h1>

                  <p className="text-xs text-purple-50 font-semibold leading-relaxed">
                    Welcome{' '}
                    {playerName.trim() ? (
                      <strong className="text-amber-300">{playerName.trim()}</strong>
                    ) : null}{' '}
                    to the <strong className="text-white">IBelong in Computer Science</strong>{' '}
                    interactive series for Year 9 students! Develop essential cybersecurity
                    awareness by spotting social engineering, protecting your personal information,
                    avoiding online scams, guarding your privacy, and earning cyber-safety badges as
                    you make smart choices online.
                  </p>
                </div>

                {/* 3 Cybersecurity Focus Highlights */}
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="bg-white/15 backdrop-blur-xs border border-white/25 rounded-2xl p-2.5">
                    <Eye className="w-4 h-4 text-amber-300 mx-auto mb-1" />
                    <div className="font-heading font-extrabold text-[10px] text-white">
                      Spot Scams
                    </div>
                  </div>
                  <div className="bg-white/15 backdrop-blur-xs border border-white/25 rounded-2xl p-2.5">
                    <Lock className="w-4 h-4 text-emerald-300 mx-auto mb-1" />
                    <div className="font-heading font-extrabold text-[10px] text-white">
                      Guard Privacy
                    </div>
                  </div>
                  <div className="bg-white/15 backdrop-blur-xs border border-white/25 rounded-2xl p-2.5">
                    <Award className="w-4 h-4 text-sky-200 mx-auto mb-1" />
                    <div className="font-heading font-extrabold text-[10px] text-white">
                      Earn Badges
                    </div>
                  </div>
                </div>

                {/* Blank Student Name Input & Continue CTA */}
                <div className="space-y-2.5">
                  <div className="bg-white/15 backdrop-blur-xs border border-white/25 rounded-2xl p-3 space-y-1.5">
                    <label
                      htmlFor="welcome-student-name"
                      className="block text-[11px] font-extrabold text-amber-200"
                    >
                      Enter Your Name to Personalise Your Challenge:
                    </label>
                    <input
                      id="welcome-student-name"
                      type="text"
                      value={playerName}
                      onChange={(e) => {
                        hasTypedWelcomeNameRef.current = true;
                        setPlayerName(e.target.value);
                      }}
                      placeholder="Type your name here..."
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white text-slate-900 placeholder-slate-400 font-bold text-xs focus:outline-none focus:ring-2 focus:ring-amber-300"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => setScreen('title')}
                    className="w-full py-3.5 px-5 rounded-2xl bg-[#4CAF50] hover:bg-[#43A047] text-white font-heading font-extrabold text-sm shadow-[0_5px_0_#2E7D32] transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>Continue to Level 1</span>
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </div>

                {/* Option B: University of Hull & School of Computer Science Attribution Card */}
                <div className="bg-white/95 rounded-2xl p-3 flex items-center gap-3 shadow-sm border border-white">
                  <UniversityOfHullLogo className="w-24 h-auto shrink-0" />
                  <p className="text-[10.5px] font-bold text-slate-700 leading-snug">
                    Designed and implemented by the{' '}
                    <span className="font-extrabold text-[#0E1B4D]">
                      School of Computer Science Cybersecurity Programme
                    </span>
                  </p>
                </div>
              </div>
            )}

            {/* --------------------------------------------------------------
                SCREEN 01: LEVEL 1 TITLE & MISSION INTRO (PAGE 2)
               -------------------------------------------------------------- */}
            {screen === 'title' && (
              <div
                className="min-h-full bg-[#4F46E5] rounded-3xl p-5 text-white flex flex-col justify-between gap-4 shadow-lg relative animate-fade-in"
                style={{
                  background:
                    'linear-gradient(145deg, #4F46E5 0%, #7C4DFF 52%, #0284C7 100%)',
                }}
              >
                <div className="space-y-2.5 pt-1">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setScreen('welcome')}
                      className="inline-flex items-center gap-0.5 px-2.5 py-1 rounded-full bg-white/20 hover:bg-white/30 text-white text-[10px] font-extrabold shrink-0 cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Back</span>
                    </button>

                    <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/20 border border-white/30 text-[10px] font-extrabold truncate">
                      <Shield className="w-3 h-3 text-amber-300 shrink-0" />
                      <span className="truncate">IBelong in Computer Science • Year 9</span>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        voice.speak(getScreenNarration('title'), 'narrator')
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/20 hover:bg-white/30 text-white text-[10px] font-extrabold shrink-0 cursor-pointer"
                    >
                      <Volume2 className="w-3 h-3 text-amber-300" />
                      <span>Listen</span>
                    </button>
                  </div>

                  <h1 className="font-heading text-2xl font-extrabold leading-tight tracking-tight">
                    Digital Life Challenge
                  </h1>
                  <div className="inline-block px-3 py-1 rounded-xl bg-slate-950/30 text-amber-200 font-heading font-extrabold text-xs">
                    Level 1: The New Follower
                  </div>

                  <p className="text-xs sm:text-sm text-purple-50 font-semibold leading-relaxed pt-1">
                    {activeName} just received an Instagram follow request from{' '}
                    <strong className="text-amber-300">@sophie_x14</strong>. Customise your
                    character and spot red flags to stay safe online!
                  </p>
                </div>

                {/* Central Preview Card */}
                <div className="bg-white/15 backdrop-blur-xs border border-white/25 rounded-3xl p-4 flex items-center gap-3.5">
                  <MiaAvatar config={miaConfig} size={80} className="w-20 h-20 shrink-0" />
                  <div className="space-y-1 text-xs">
                    <div className="font-heading font-extrabold text-white">
                      Your Mission:
                    </div>
                    <ul className="space-y-1 text-purple-50 font-bold text-[11px]">
                      <li>• Inspect suspicious profile clues</li>
                      <li>• Spot social engineering tactics</li>
                      <li>• Protect personal information</li>
                    </ul>
                  </div>
                </div>

                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setScreen('avatar')}
                    className="w-full py-3.5 px-5 rounded-2xl bg-[#4CAF50] hover:bg-[#43A047] text-white font-heading font-extrabold text-sm shadow-[0_5px_0_#2E7D32] transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>START LEVEL 1</span>
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </div>
              </div>
            )}

            {/* --------------------------------------------------------------
                SCREEN 02: RICHLY ILLUSTRATED AVATAR CUSTOMISER (PAGE 3)
               -------------------------------------------------------------- */}
            {screen === 'avatar' && (
              <div className="bg-white rounded-3xl p-4 shadow-md border border-purple-100 space-y-3 animate-fade-in">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setScreen('title')}
                    className="inline-flex items-center gap-0.5 px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-extrabold cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Back</span>
                  </button>
                  <div className="text-center">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#7C4DFF]">
                      Step 1 • Character Studio
                    </span>
                    <h2 className="font-heading text-base font-extrabold text-slate-900">
                      Create {activeName}’s Look
                    </h2>
                  </div>
                  <div className="w-12" />
                </div>

                {/* Expressive Illustrated Portrait & Chosen Name Badge */}
                <div className="relative flex flex-col items-center bg-gradient-to-b from-purple-50 via-pink-50/60 to-amber-50/50 rounded-2xl p-3 border border-purple-100">
                  <div className="w-28 h-28 rounded-full bg-white shadow-md ring-2 ring-[#7C4DFF]/30 flex items-center justify-center shrink-0">
                    <MiaAvatar config={miaConfig} size={96} className="w-24 h-24" />
                  </div>

                  <div className="mt-2 px-3.5 py-1 rounded-full bg-white border border-purple-200 font-heading font-extrabold text-xs text-slate-900 shadow-2xs">
                    {activeName} • Year 9 Student
                  </div>
                </div>

                {/* Skin Tone & Hair Colour */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <div className="text-[10px] font-extrabold text-slate-500 mb-1">
                      Skin Tone
                    </div>
                    <div className="flex items-center gap-1.5">
                      {['#FDE0C8', '#F3C39B', '#D69A6A', '#9E623B', '#5C341E'].map((tone) => (
                        <button
                          key={tone}
                          type="button"
                          onClick={() => setMiaConfig((c) => ({ ...c, skinTone: tone }))}
                          style={{ backgroundColor: tone }}
                          className={`w-6 h-6 rounded-full border-2 transition cursor-pointer ${
                            miaConfig.skinTone === tone
                              ? 'border-[#7C4DFF] scale-110'
                              : 'border-white shadow-xs'
                          }`}
                        />
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="text-[10px] font-extrabold text-slate-500 mb-1">
                      Hair Colour
                    </div>
                    <div className="flex items-center gap-1.5">
                      {['#3B2314', '#111827', '#B45309', '#991B1B', '#7C3AED'].map((hc) => (
                        <button
                          key={hc}
                          type="button"
                          onClick={() => setMiaConfig((c) => ({ ...c, hairColor: hc }))}
                          style={{ backgroundColor: hc }}
                          className={`w-6 h-6 rounded-full border-2 transition cursor-pointer ${
                            miaConfig.hairColor === hc
                              ? 'border-[#7C4DFF] scale-110'
                              : 'border-white shadow-xs'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                {/* Hair Style */}
                <div>
                  <div className="text-[10px] font-extrabold text-slate-500 mb-1">
                    Hair Style
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[
                      { id: 'long', label: 'Long' },
                      { id: 'bob', label: 'Bob' },
                      { id: 'ponytail', label: 'Ponytail' },
                      { id: 'buns', label: 'Twin Buns' },
                    ].map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setMiaConfig((c) => ({ ...c, hairStyle: st.id }))}
                        className={`py-1.5 px-2 rounded-xl text-[11px] font-extrabold border transition cursor-pointer ${
                          miaConfig.hairStyle === st.id
                            ? 'bg-purple-50 border-[#7C4DFF] text-[#7C4DFF]'
                            : 'bg-slate-50 border-slate-200 text-slate-600'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Outfit Style & Colour */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <div className="text-[10px] font-extrabold text-slate-500 mb-1">
                      Outfit
                    </div>
                    <div className="flex gap-1">
                      {[
                        { id: 'hoodie', label: 'Hoodie' },
                        { id: 'jacket', label: 'Jacket' },
                        { id: 'varsity', label: 'Varsity' },
                      ].map((o) => (
                        <button
                          key={o.id}
                          type="button"
                          onClick={() => setMiaConfig((c) => ({ ...c, outfitStyle: o.id }))}
                          className={`flex-1 py-1.5 rounded-xl text-[10px] font-extrabold border cursor-pointer ${
                            miaConfig.outfitStyle === o.id
                              ? 'bg-purple-50 border-[#7C4DFF] text-[#7C4DFF]'
                              : 'bg-slate-50 border-slate-200 text-slate-600'
                          }`}
                        >
                          {o.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="text-[10px] font-extrabold text-slate-500 mb-1">
                      Outfit Colour
                    </div>
                    <div className="flex items-center gap-1.5">
                      {['#7C4DFF', '#EC4899', '#0284C7', '#10B981', '#F59E0B'].map((oc) => (
                        <button
                          key={oc}
                          type="button"
                          onClick={() => setMiaConfig((c) => ({ ...c, outfitColor: oc }))}
                          style={{ backgroundColor: oc }}
                          className={`w-6 h-6 rounded-full border-2 transition cursor-pointer ${
                            miaConfig.outfitColor === oc
                              ? 'border-slate-900 scale-110'
                              : 'border-white shadow-xs'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                {/* Accessory */}
                <div>
                  <div className="text-[10px] font-extrabold text-slate-500 mb-1">
                    Accessory
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { id: 'headphones', label: 'Headphones' },
                      { id: 'glasses', label: 'Glasses' },
                      { id: 'star', label: 'Star Clip' },
                    ].map((acc) => (
                      <button
                        key={acc.id}
                        type="button"
                        onClick={() => setMiaConfig((c) => ({ ...c, accessory: acc.id }))}
                        className={`py-1.5 px-2 rounded-xl text-[11px] font-extrabold border transition cursor-pointer ${
                          miaConfig.accessory === acc.id
                            ? 'bg-purple-50 border-[#7C4DFF] text-[#7C4DFF]'
                            : 'bg-slate-50 border-slate-200 text-slate-600'
                        }`}
                      >
                        {acc.label}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setScreen('bedroom')}
                  className="w-full py-3 px-4 rounded-2xl bg-[#7C4DFF] hover:bg-indigo-600 text-white font-heading font-extrabold text-xs shadow-[0_4px_0_#4C1D95] transition flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <span>CONTINUE TO STORY</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* --------------------------------------------------------------
                SCREEN 03: SCENIC BEDROOM WITH NATURE WINDOW, DESK, LAPTOP & PHONE
               -------------------------------------------------------------- */}
            {screen === 'bedroom' && (
              <div className="bg-white rounded-3xl p-4 shadow-md border border-purple-100 space-y-3.5 animate-fade-in">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setScreen('avatar')}
                      className="inline-flex items-center gap-0.5 px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-extrabold cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Back</span>
                    </button>
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#7C4DFF]">
                      Scene 1 • {activeName}’s Room
                    </span>
                  </div>
                  <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                    {deviceTime}
                  </span>
                </div>

                <BedroomIllustration
                  miaConfig={miaConfig}
                  onTapDeskPhone={handleEnterPhoneFromBedroom}
                />

                <p className="text-xs text-slate-700 font-semibold leading-relaxed">
                  Beside the sunny window overlooking the trees, <strong>{activeName}</strong> is
                  studying on her laptop when her phone on the wooden desk buzzes with a new{' '}
                  <strong className="text-pink-600">Instagram</strong> message!
                </p>

                {/* Incoming Phone Notification Banner */}
                <button
                  type="button"
                  onClick={handleEnterPhoneFromBedroom}
                  className="w-full text-left p-3 rounded-2xl bg-gradient-to-r from-pink-50 via-purple-50 to-indigo-50 border-2 border-pink-300 hover:border-pink-500 transition flex items-center justify-between gap-2.5 shadow-xs cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <InstagramLogo className="w-9 h-9 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[10px] font-extrabold uppercase tracking-wider text-pink-600">
                        Instagram • New Request
                      </div>
                      <div className="font-heading font-extrabold text-xs text-slate-900 truncate">
                        @sophie_x14 wants to follow {activeName}
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-5 h-5 text-pink-600 shrink-0" />
                </button>
              </div>
            )}

            {/* --------------------------------------------------------------
                SCREEN 04: INSTAGRAM FOLLOW REQUEST
               -------------------------------------------------------------- */}
            {screen === 'notification' && (
              <div className="bg-white rounded-3xl p-4 shadow-md border border-purple-100 space-y-3.5 animate-fade-in">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setScreen('bedroom')}
                      className="inline-flex items-center gap-0.5 px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-extrabold cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Back</span>
                    </button>
                    <InstagramLogo className="w-5 h-5 shrink-0" />
                    <span className="font-heading font-extrabold text-xs text-slate-900">
                      Follow Request
                    </span>
                  </div>
                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-pink-100 text-pink-700 shrink-0">
                    Just now
                  </span>
                </div>

                {/* @sophie_x14 Profile Preview Card */}
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-2.5">
                  <div className="flex items-center gap-3">
                    <div className="p-0.5 rounded-full bg-gradient-to-tr from-amber-400 via-pink-500 to-purple-600">
                      <SophieAvatar className="w-14 h-14" />
                    </div>
                    <div>
                      <div className="font-heading font-extrabold text-sm text-slate-900">
                        @sophie_x14
                      </div>
                      <div className="text-[11px] font-bold text-slate-500">
                        Sophie • Year 9 Student
                      </div>
                      <div className="text-[10px] font-extrabold text-rose-600 mt-0.5">
                        0 mutual friends
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 text-center bg-white rounded-xl p-2 border border-slate-200/80 text-xs">
                    <div>
                      <div className="font-heading font-extrabold text-slate-900">0</div>
                      <div className="text-[10px] font-bold text-slate-500">Posts</div>
                    </div>
                    <div>
                      <div className="font-heading font-extrabold text-slate-900">3</div>
                      <div className="text-[10px] font-bold text-slate-500">Followers</div>
                    </div>
                    <div>
                      <div className="font-heading font-extrabold text-slate-900">850</div>
                      <div className="text-[10px] font-bold text-slate-500">Following</div>
                    </div>
                  </div>
                </div>

                <p className="text-xs text-slate-700 font-semibold leading-relaxed">
                  {activeName} doesn’t recognise <strong>@sophie_x14</strong>. What should{' '}
                  {activeName} do first?
                </p>

                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => {
                      applyScoreChange({ xpDelta: 10, safetyDelta: 10 });
                      setScreen('investigation');
                    }}
                    className="w-full py-3 px-4 rounded-2xl bg-[#7C4DFF] hover:bg-indigo-600 text-white font-heading font-extrabold text-xs shadow-[0_4px_0_#4C1D95] transition flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Search className="w-4 h-4 text-amber-300" />
                    <span>Inspect Profile with Magnifying Glass (+10 XP)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      applyScoreChange({ xpDelta: 5, safetyDelta: 5 });
                      openChatStage(
                        `Good caution! Let’s see what @sophie_x14 says when ${activeName} messages carefully.`
                      );
                    }}
                    className="w-full py-2.5 px-4 rounded-2xl bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 font-heading font-extrabold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Message Carefully First</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      applyScoreChange({ xpDelta: -10, safetyDelta: -15 });
                      openChatStage(
                        `Careful! Accepting an unknown follower right away lets them message ${activeName} directly.`
                      );
                    }}
                    className="w-full py-2.5 px-4 rounded-2xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 font-heading font-extrabold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <UserCheck className="w-4 h-4" />
                    <span>Accept Follow Request</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      applyScoreChange({ xpDelta: 15, safetyDelta: 15 });
                      openChatStage(
                        `Smart instinct! Before ${activeName} blocks her, @sophie_x14 sends a DM request—let’s practice handling it safely!`
                      );
                    }}
                    className="w-full py-2.5 px-4 rounded-2xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-heading font-extrabold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <UserX className="w-4 h-4" />
                    <span>Decline &amp; Check Message Request</span>
                  </button>
                </div>
              </div>
            )}

            {/* --------------------------------------------------------------
                SCREEN 05: INTERACTIVE MAGNIFYING-GLASS INVESTIGATION
               -------------------------------------------------------------- */}
            {screen === 'investigation' && (
              <InteractiveMagnifyingInvestigation
                foundClues={foundClues}
                onDiscoverClue={handleDiscoverClue}
                onBack={() => setScreen(chatHistory.length > 0 ? 'chat' : 'notification')}
                onComplete={() =>
                  openChatStage(
                    `You spotted ${foundClues.length} warning signs! Now @sophie_x14 sends a direct message—keep ${activeName}’s personal info safe!`
                  )
                }
              />
            )}

            {/* --------------------------------------------------------------
                SCREEN 06: INSTAGRAM DIRECT MESSAGE CHAT (3-STAGE ESCALATION)
               -------------------------------------------------------------- */}
            {screen === 'chat' && (
              <div className="bg-white rounded-3xl p-3.5 shadow-md border border-purple-100 flex flex-col h-full min-h-[540px] animate-fade-in">
                {/* Instagram DM Header */}
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <div className="flex items-center gap-2">
                    <SophieAvatar className="w-9 h-9" />
                    <div>
                      <div className="font-heading font-extrabold text-xs text-slate-900 flex items-center gap-1">
                        <span>@sophie_x14</span>
                        <span className="w-2 h-2 rounded-full bg-emerald-500" />
                      </div>
                      <div className="text-[10px] font-bold text-slate-400">
                        Active now • Instagram Direct
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setScreen('investigation')}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-purple-50 hover:bg-purple-100 border border-purple-200 text-[#7C4DFF] text-[10px] font-extrabold cursor-pointer"
                      title="Inspect @sophie_x14 with Magnifying Glass"
                    >
                      <Search className="w-3 h-3" />
                      <span>Inspect</span>
                    </button>
                    <InstagramLogo className="w-5 h-5" />
                  </div>
                </div>

                {/* Instagram Story Rings Bar */}
                <div className="flex items-center gap-2.5 py-2 border-b border-slate-100 overflow-x-auto">
                  <div className="flex flex-col items-center shrink-0">
                    <div className="p-0.5 rounded-full bg-gradient-to-tr from-amber-400 via-pink-500 to-purple-600">
                      <MiaAvatar config={miaConfig} className="w-8 h-8" />
                    </div>
                    <span className="text-[9px] font-bold text-slate-500 mt-0.5">
                      {activeName}
                    </span>
                  </div>
                  <div className="flex flex-col items-center shrink-0">
                    <div className="p-0.5 rounded-full bg-slate-200">
                      <SophieAvatar className="w-8 h-8" />
                    </div>
                    <span className="text-[9px] font-bold text-slate-500 mt-0.5">
                      sophie_x14
                    </span>
                  </div>
                  <div className="flex-1 bg-amber-50 border border-amber-200 rounded-xl px-2.5 py-1.5 text-[10px] font-bold text-amber-900">
                    <Lock className="w-3 h-3 inline mr-1 text-amber-600" />
                    Never share your school, other socials, or phone number!
                  </div>
                </div>

                {/* Coach Feedback Banner */}
                {chatFeedback && (
                  <div className="mt-2 p-2.5 rounded-xl bg-purple-50 border border-purple-200 text-[11px] font-bold text-slate-800">
                    {chatFeedback}
                  </div>
                )}

                {/* Chat Message Bubbles */}
                <div className="flex-1 overflow-y-auto py-3 space-y-2.5">
                  {chatHistory.map((msg) => {
                    const isMia = msg.from === 'mia';
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isMia ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[82%] px-3.5 py-2.5 rounded-2xl text-xs font-semibold leading-snug shadow-2xs ${
                            isMia
                              ? 'bg-[#7C4DFF] text-white rounded-br-xs'
                              : 'bg-slate-100 text-slate-800 rounded-bl-xs'
                          }`}
                        >
                          {msg.text}
                        </div>
                        <div className="flex items-center gap-1 mt-0.5 px-1 text-[9px] font-bold text-slate-400">
                          <span>{msg.time}</span>
                          {isMia && msg.receipt && (
                            <span className="text-[#7C4DFF] font-extrabold">{msg.receipt}</span>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {isSophieTyping && (
                    <div className="flex items-center gap-1.5 px-3 py-2 rounded-2xl bg-slate-100 w-fit">
                      <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce" />
                      <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:150ms]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:300ms]" />
                    </div>
                  )}
                  <div ref={chatEndRef} />
                </div>

                {/* Reply Choices or Post-Chat Continue */}
                {!chatOutcome ? (
                  <div className="pt-2 border-t border-slate-100 space-y-1.5">
                    <div className="flex items-center justify-between text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                      <span>Choose {activeName}’s Reply:</span>
                      {currentChatNode?.stepLabel && (
                        <span className="text-[#7C4DFF]">{currentChatNode.stepLabel}</span>
                      )}
                    </div>
                    {currentChatNode?.choices.map((choice) => (
                      <button
                        key={choice.id}
                        type="button"
                        disabled={isSophieTyping}
                        onClick={() => handleChatChoice(choice)}
                        className="w-full text-left p-2.5 rounded-xl bg-slate-50 hover:bg-purple-50 border border-slate-200 hover:border-[#7C4DFF] transition flex items-center justify-between gap-2 disabled:opacity-50 cursor-pointer"
                      >
                        <span className="text-[11px] font-bold text-slate-800 leading-snug">
                          {personalize(choice.label)}
                        </span>
                        <Send className="w-3.5 h-3.5 text-[#7C4DFF] shrink-0" />
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    <div
                      className={`p-3 rounded-2xl border text-xs font-bold ${
                        chatOutcome === 'safe_end'
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                          : 'bg-rose-50 border-rose-300 text-rose-950'
                      }`}
                    >
                      {chatOutcome === 'safe_end'
                        ? `Safe Outcome! ${activeName} refused to share personal details and blocked @sophie_x14.`
                        : `Risky Outcome! Sharing a phone number with an unverified stranger compromises privacy.`}
                    </div>
                    <button
                      type="button"
                      onClick={handleStartQuiz}
                      className="w-full py-3 px-4 rounded-2xl bg-[#4CAF50] hover:bg-[#43A047] text-white font-heading font-extrabold text-xs shadow-[0_4px_0_#2E7D32] transition flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <span>CONTINUE TO REFLECTION QUIZ</span>
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* --------------------------------------------------------------
                SCREEN 07: REFLECTION QUIZ WITH VOICE NARRATION
               -------------------------------------------------------------- */}
            {screen === 'quiz' && currentQuestion && (
              <div className="bg-white rounded-3xl p-4 shadow-md border border-purple-100 space-y-3.5 animate-fade-in">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-[#7C4DFF]">
                    <HelpCircle className="w-3.5 h-3.5" />
                    <span>
                      Reflection Check • Question {quizIndex + 1} of {REFLECTION_QUIZ.length}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => speakQuizQuestionAndOptions(quizIndex)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-purple-100 hover:bg-purple-200 text-[#7C4DFF] text-[10px] font-extrabold cursor-pointer"
                  >
                    <Volume2 className="w-3 h-3" />
                    <span>Read Aloud</span>
                  </button>
                </div>

                <h3 className="font-heading font-extrabold text-sm text-slate-900 leading-snug">
                  {personalize(currentQuestion.question)}
                </h3>

                <div className="space-y-2">
                  {currentQuestion.options.map((opt) => {
                    const isSelected = selectedQuizOption === opt.id;
                    const showResult = Boolean(selectedQuizOption);

                    let cardStyle =
                      'bg-slate-50 border-slate-200 hover:border-[#7C4DFF] text-slate-800';
                    if (showResult) {
                      if (opt.correct) {
                        cardStyle = 'bg-emerald-50 border-emerald-500 text-emerald-950';
                      } else if (isSelected) {
                        cardStyle = 'bg-rose-50 border-rose-500 text-rose-950';
                      } else {
                        cardStyle = 'bg-slate-50 border-slate-200 text-slate-500 opacity-75';
                      }
                    }

                    return (
                      <div
                        key={opt.id}
                        className={`rounded-2xl border-2 p-3 transition ${cardStyle}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => handleSelectQuizOption(opt)}
                            className="flex-1 text-left cursor-pointer"
                          >
                            <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#7C4DFF] mb-0.5">
                              {opt.letter}
                            </div>
                            <div className="text-xs font-bold leading-snug">
                              {personalize(opt.text)}
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              voice.speak(personalize(`${opt.letter}: ${opt.text}`), 'narrator')
                            }
                            className="p-1.5 rounded-full bg-white hover:bg-purple-100 text-[#7C4DFF] border border-purple-200 shrink-0 cursor-pointer"
                            title={`Listen to ${opt.letter}`}
                          >
                            <Volume2 className="w-3 h-3" />
                          </button>
                        </div>

                        {showResult && (isSelected || opt.correct) && (
                          <div className="mt-2 pt-1.5 border-t border-black/10 text-[11px] font-bold flex items-start gap-1">
                            {opt.correct ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                            )}
                            <span>{personalize(opt.explanation)}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {selectedQuizOption && (
                  <button
                    type="button"
                    onClick={handleNextQuizQuestion}
                    className="w-full py-3 px-4 rounded-2xl bg-[#7C4DFF] hover:bg-indigo-600 text-white font-heading font-extrabold text-xs shadow-[0_4px_0_#4C1D95] transition flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <span>
                      {quizIndex + 1 < REFLECTION_QUIZ.length
                        ? 'NEXT QUESTION'
                        : 'SEE LEVEL 1 RESULTS'}
                    </span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}

            {/* --------------------------------------------------------------
                SCREEN 08: LEVEL 1 SUMMARY & EARNED BADGES
               -------------------------------------------------------------- */}
            {screen === 'results' && (
              <div className="bg-white rounded-3xl p-4 shadow-md border border-purple-100 space-y-3.5 animate-fade-in">
                <div className="text-center space-y-1">
                  <div className="mx-auto w-16 h-16 rounded-full bg-purple-100 flex items-center justify-center">
                    <MiaAvatar config={miaConfig} className="w-14 h-14" />
                  </div>
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#4CAF50]">
                    Level 1 Complete!
                  </span>
                  <h2 className="font-heading text-lg font-extrabold text-slate-900">
                    Well Done, {activeName}!
                  </h2>
                </div>

                {/* Final Stats */}
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="p-2.5 rounded-2xl bg-amber-50 border border-amber-200">
                    <div className="font-heading font-extrabold text-base text-amber-600">
                      {xp}
                    </div>
                    <div className="text-[10px] font-extrabold text-slate-600">Total XP</div>
                  </div>
                  <div className="p-2.5 rounded-2xl bg-emerald-50 border border-emerald-200">
                    <div className="font-heading font-extrabold text-base text-emerald-600">
                      {safetyScore}%
                    </div>
                    <div className="text-[10px] font-extrabold text-slate-600">Safety Score</div>
                  </div>
                  <div className="p-2.5 rounded-2xl bg-purple-50 border border-purple-200">
                    <div className="font-heading font-extrabold text-base text-[#7C4DFF]">
                      {quizCorrectCount}/{REFLECTION_QUIZ.length}
                    </div>
                    <div className="text-[10px] font-extrabold text-slate-600">Quiz Score</div>
                  </div>
                </div>

                {/* Earned Badges */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                    Badges Earned ({unlockedBadges.length})
                  </div>
                  {unlockedBadges.length === 0 ? (
                    <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-600">
                      Play again and use the magnifying glass to unlock Digital Detective &amp; Privacy Protector badges!
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      {unlockedBadges.map((bId) => {
                        const b = BADGES[bId];
                        if (!b) return null;
                        return (
                          <div
                            key={bId}
                            className="p-2.5 rounded-2xl bg-gradient-to-br from-purple-50 to-indigo-50 border border-purple-200 flex items-center gap-2"
                          >
                            <div
                              className={`w-8 h-8 rounded-xl bg-gradient-to-br ${b.color} flex items-center justify-center shrink-0`}
                            >
                              <Award className="w-4 h-4 text-white" />
                            </div>
                            <div className="min-w-0">
                              <div className="font-heading font-extrabold text-[11px] text-slate-900 truncate">
                                {b.title}
                              </div>
                              <div className="text-[9px] font-bold text-slate-500 leading-tight">
                                {b.description}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Key Takeaways */}
                <div className="p-3 rounded-2xl bg-sky-50 border border-sky-200 space-y-1 text-[11px] font-bold text-slate-700">
                  <div className="font-heading font-extrabold text-sky-900 flex items-center gap-1">
                    <Eye className="w-3.5 h-3.5 text-sky-600" />
                    <span>Key Safety Takeaways:</span>
                  </div>
                  <p>• Check new follower profiles for 0 posts, cartoon avatars, and new creation dates.</p>
                  <p>• Never share your school, other social handles, or phone number with strangers.</p>
                </div>

                <button
                  type="button"
                  onClick={handleRestartGame}
                  className="w-full py-3 px-4 rounded-2xl bg-[#7C4DFF] hover:bg-indigo-600 text-white font-heading font-extrabold text-xs shadow-[0_4px_0_#4C1D95] transition flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>PLAY LEVEL 1 AGAIN</span>
                </button>
              </div>
            )}
          </div>

          {/* Smartphone Bottom Home Indicator Bar */}
          <div className="py-2 bg-[#F8F9FC] flex justify-center">
            <div className="w-28 h-1 bg-slate-300 rounded-full" />
          </div>
        </div>
        </div>
      </div>
    </div>
  );
}