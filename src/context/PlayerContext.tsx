import {
  createContext,
  useContext,
  useState,
  useRef,
  useCallback,
  useEffect,
  type ReactNode,
} from 'react';
import type { Track } from '@/types/database';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { fetchTracksByIds } from '@/lib/tracks';
import { saveQueueState, loadQueueState, clearQueueState } from '@/lib/queueStorage';
import { savePlaybackState } from '@/lib/playback';
import { registerListenForStreak } from '@/lib/streaks';
import { cacheTrackForOffline, getCachedAudioBlobUrl, getDataSaverEnabled } from '@/lib/offlineCache';

export interface PlayerTrack extends Track {
  artist_name?: string;
  artist_avatar?: string | null;
}

export type RepeatMode = 'none' | 'track' | 'queue';

interface PlayerState {
  currentTrack: PlayerTrack | null;
  queue: PlayerTrack[];
  queueIndex: number;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isExpanded: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  playTrack: (track: PlayerTrack, queue?: PlayerTrack[]) => void;
  togglePlay: () => void;
  next: () => void;
  prev: () => void;
  seek: (time: number) => void;
  setVolume: (v: number) => void;
  setExpanded: (expanded: boolean) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  reorderQueue: (from: number, to: number) => void;
  removeFromQueue: (index: number) => void;
  addToQueue: (track: PlayerTrack) => void;
  stop: () => void;
}

const PlayerContext = createContext<PlayerState | undefined>(undefined);

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function PlayerProvider({ children }: { children: ReactNode }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  if (!audioRef.current && typeof Audio !== 'undefined') {
    audioRef.current = new Audio();
  }

  const { user } = useAuth();
  const userRef = useRef(user);
  userRef.current = user;

  const [currentTrack, setCurrentTrack] = useState<PlayerTrack | null>(null);
  const [queue, setQueue] = useState<PlayerTrack[]>([]);
  const [queueIndex, setQueueIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(1);
  const [isExpanded, setExpanded] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>('none');
  const playedRef = useRef<string | null>(null);
  const hydratedRef = useRef(false);
  const pendingRestoreTimeRef = useRef(0);
  const pendingSeekOnLoadRef = useRef(0);
  const cachedRef = useRef<string | null>(null);
  const currentPlayIdRef = useRef<string | null>(null);

  const finalizePlayDuration = useCallback((seconds: number) => {
    const playId = currentPlayIdRef.current;
    if (!playId || seconds <= 0) return;
    Promise.resolve(
      supabase.from('track_plays').update({ duracao_ouvida_segundos: Math.round(seconds) }).eq('id', playId)
    ).then(() => undefined).catch(() => undefined);
  }, []);

  const registerPlay = useCallback((track: PlayerTrack) => {
    if (playedRef.current === track.id) return;
    playedRef.current = track.id;
    currentPlayIdRef.current = null;
    const uid = userRef.current?.id;
    Promise.resolve(
      supabase.from('track_plays').insert({ track_id: track.id, user_id: uid || null }).select('id').single()
    )
      .then((res) => {
        const id = (res as { data?: { id: string } | null }).data?.id;
        if (id) currentPlayIdRef.current = id;
      })
      .catch(() => undefined);
    if (uid) {
      registerListenForStreak(uid).catch(() => undefined);
    }
  }, []);

  const loadTokenRef = useRef(0);

  const loadAndPlay = useCallback((track: PlayerTrack) => {
    const audio = audioRef.current;
    if (!audio) return;
    cachedRef.current = null;
    const token = ++loadTokenRef.current;

    if (track.audio_url) {
      audio.preload = getDataSaverEnabled() ? 'metadata' : 'auto';
      (async () => {
        // Prefere o cache offline se a faixa já lá estiver (poupa dados e funciona sem rede)
        const cachedUrl = await getCachedAudioBlobUrl(track);
        if (loadTokenRef.current !== token) return; // já avançou para outra faixa entretanto
        audio.src = cachedUrl || track.audio_url!;
        try {
          await audio.play();
          if (loadTokenRef.current !== token) return;
          setIsPlaying(true);
          registerPlay(track);
        } catch {
          if (loadTokenRef.current === token) setIsPlaying(false);
        }
      })();
    } else {
      setIsPlaying(true);
      registerPlay(track);
    }
  }, [registerPlay]);

  const playTrack = useCallback((track: PlayerTrack, newQueue?: PlayerTrack[]) => {
    finalizePlayDuration(audioRef.current?.currentTime || 0);
    playedRef.current = null;
    pendingRestoreTimeRef.current = 0;
    if (newQueue && newQueue.length > 0) {
      let q = newQueue;
      if (shuffle) q = shuffleArray(newQueue);
      setQueue(q);
      const idx = q.findIndex((t) => t.id === track.id);
      setQueueIndex(idx >= 0 ? idx : 0);
    } else {
      setQueue([track]);
      setQueueIndex(0);
    }
    setCurrentTrack(track);
    loadAndPlay(track);
  }, [shuffle, loadAndPlay, finalizePlayDuration]);

  const togglePlay = useCallback(() => {
    if (!currentTrack) return;
    const audio = audioRef.current;
    if (!audio || !currentTrack.audio_url) {
      setIsPlaying((p) => !p);
      return;
    }
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      audio.play().then(() => setIsPlaying(true)).catch(() => {});
    }
  }, [currentTrack, isPlaying]);

  const next = useCallback(() => {
    if (queue.length === 0) return;
    if (repeat === 'track') {
      const track = queue[queueIndex];
      const audio = audioRef.current;
      if (audio) {
        audio.currentTime = 0;
        audio.play().then(() => setIsPlaying(true)).catch(() => {});
      }
      registerPlay(track);
      return;
    }
    let nextIdx = queueIndex + 1;
    if (nextIdx >= queue.length) {
      if (repeat === 'queue') {
        nextIdx = 0;
      } else {
        setIsPlaying(false);
        return;
      }
    }
    setQueueIndex(nextIdx);
    const track = queue[nextIdx];
    setCurrentTrack(track);
    finalizePlayDuration(audioRef.current?.currentTime || 0);
    playedRef.current = null;
    pendingRestoreTimeRef.current = 0;
    loadAndPlay(track);
  }, [queue, queueIndex, repeat, loadAndPlay, registerPlay, finalizePlayDuration]);

  const prev = useCallback(() => {
    if (queue.length === 0) return;
    const audio = audioRef.current;
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0;
      setCurrentTime(0);
      return;
    }
    let prevIdx = queueIndex - 1;
    if (prevIdx < 0) {
      if (repeat === 'queue') {
        prevIdx = queue.length - 1;
      } else {
        prevIdx = 0;
      }
    }
    setQueueIndex(prevIdx);
    const track = queue[prevIdx];
    setCurrentTrack(track);
    finalizePlayDuration(audioRef.current?.currentTime || 0);
    playedRef.current = null;
    pendingRestoreTimeRef.current = 0;
    loadAndPlay(track);
  }, [queue, queueIndex, repeat, loadAndPlay, finalizePlayDuration]);

  const seek = useCallback((time: number) => {
    if (audioRef.current) {
      audioRef.current.currentTime = time;
      setCurrentTime(time);
    }
  }, []);

  const setVolume = useCallback((v: number) => {
    setVolumeState(v);
    if (audioRef.current) audioRef.current.volume = v;
  }, []);

  const toggleShuffle = useCallback(() => {
    setShuffle((s) => {
      if (!s && queue.length > 1) {
        const shuffled = shuffleArray(queue);
        const currIdx = shuffled.findIndex((t) => t.id === currentTrack?.id);
        setQueue(shuffled);
        setQueueIndex(currIdx >= 0 ? currIdx : 0);
      }
      return !s;
    });
  }, [queue, currentTrack]);

  const cycleRepeat = useCallback(() => {
    setRepeat((r) => (r === 'none' ? 'queue' : r === 'queue' ? 'track' : 'none'));
  }, []);

  const reorderQueue = useCallback((from: number, to: number) => {
    setQueue((q) => {
      const copy = [...q];
      const [item] = copy.splice(from, 1);
      copy.splice(to, 0, item);
      const newIdx = copy.findIndex((t) => t.id === currentTrack?.id);
      setQueueIndex(newIdx >= 0 ? newIdx : 0);
      return copy;
    });
  }, [currentTrack]);

  const removeFromQueue = useCallback((index: number) => {
    if (queue.length <= 1) return;
    setQueue((q) => q.filter((_, i) => i !== index));
    if (index < queueIndex) {
      setQueueIndex((i) => i - 1);
    } else if (index === queueIndex) {
      const newIdx = Math.min(queueIndex, queue.length - 2);
      setQueueIndex(newIdx);
      const track = queue[newIdx];
      setCurrentTrack(track);
      playedRef.current = null;
      loadAndPlay(track);
    }
  }, [queue, queueIndex, loadAndPlay]);

  const addToQueue = useCallback((track: PlayerTrack) => {
    setQueue((q) => [...q, track]);
  }, []);

  const stop = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
    }
    setCurrentTrack(null);
    setIsPlaying(false);
    setQueue([]);
    setQueueIndex(0);
    setCurrentTime(0);
    setDuration(0);
    setExpanded(false);
    playedRef.current = null;
    clearQueueState();
  }, []);

  // Restaurar fila persistida ao carregar a app (sem tocar automaticamente)
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    const saved = loadQueueState();
    if (!saved) return;

    (async () => {
      const tracks = await fetchTracksByIds(saved.trackIds);
      const byId = new Map(tracks.map((t) => [t.id, t]));
      const restoredQueue = saved.trackIds
        .map((id) => byId.get(id))
        .filter((t): t is Track => !!t) as PlayerTrack[];
      if (restoredQueue.length === 0) return;

      const idx = Math.min(saved.queueIndex, restoredQueue.length - 1);
      setQueue(restoredQueue);
      setQueueIndex(idx);
      setCurrentTrack(restoredQueue[idx]);
      setShuffle(saved.shuffle);
      setRepeat(saved.repeat);
      pendingRestoreTimeRef.current = saved.currentTime || 0;
      setCurrentTime(saved.currentTime || 0);

      const audio = audioRef.current;
      const track = restoredQueue[idx];
      if (audio && track.audio_url) {
        pendingSeekOnLoadRef.current = saved.currentTime || 0;
        audio.src = track.audio_url;
        audio.currentTime = saved.currentTime || 0; // melhor esforço imediato
        audio.load();
      }
      // Nunca reproduzir automaticamente ao restaurar — fica pausado, pronto a retomar
      setIsPlaying(false);
    })();
  }, []);

  // Persistir a fila (localStorage) sempre que muda
  useEffect(() => {
    if (queue.length === 0) {
      clearQueueState();
      return;
    }
    saveQueueState({
      trackIds: queue.map((t) => t.id),
      queueIndex,
      currentTime: pendingRestoreTimeRef.current,
      shuffle,
      repeat,
    });
  }, [queue, queueIndex, shuffle, repeat]);

  // Guardar a posição atual periodicamente (localStorage sempre; base de dados se autenticado)
  useEffect(() => {
    if (!isPlaying || !currentTrack) return;
    const interval = setInterval(() => {
      const audio = audioRef.current;
      if (!audio) return;
      pendingRestoreTimeRef.current = audio.currentTime;
      saveQueueState({
        trackIds: queue.map((t) => t.id),
        queueIndex,
        currentTime: audio.currentTime,
        shuffle,
        repeat,
      });
      const uid = userRef.current?.id;
      if (uid && currentTrack) {
        savePlaybackState(uid, currentTrack.id, audio.currentTime).catch(() => undefined);
      }
      finalizePlayDuration(audio.currentTime);
    }, 5000);
    return () => clearInterval(interval);
  }, [isPlaying, currentTrack, queue, queueIndex, shuffle, repeat, finalizePlayDuration]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onTime = () => {
      setCurrentTime(audio.currentTime);
      // Guarda a faixa em cache offline temporário depois de ouvida a sério (15s+),
      // evitando cachear faixas em que a pessoa só passou por cima
      if (currentTrack && audio.currentTime > 15 && cachedRef.current !== currentTrack.id) {
        cachedRef.current = currentTrack.id;
        cacheTrackForOffline(currentTrack).catch(() => undefined);
      }
    };
    const onDur = () => {
      setDuration(audio.duration || 0);
      if (pendingSeekOnLoadRef.current > 0) {
        audio.currentTime = pendingSeekOnLoadRef.current;
        pendingSeekOnLoadRef.current = 0;
      }
    };
    const onEnd = () => {
      if (repeat === 'track') {
        audio.currentTime = 0;
        audio.play().then(() => setIsPlaying(true)).catch(() => {});
        return;
      }
      next();
    };
    const onError = () => {
      // Se a rede falhar (ex: sem internet), tenta recuperar do cache offline
      if (!currentTrack || !currentTrack.audio_url) return;
      getCachedAudioBlobUrl(currentTrack).then((cachedUrl) => {
        if (cachedUrl && audio.src !== cachedUrl) {
          audio.src = cachedUrl;
          audio.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
        } else {
          setIsPlaying(false);
        }
      });
    };

    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('loadedmetadata', onDur);
    audio.addEventListener('ended', onEnd);
    audio.addEventListener('error', onError);
    return () => {
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('loadedmetadata', onDur);
      audio.removeEventListener('ended', onEnd);
      audio.removeEventListener('error', onError);
    };
  }, [next, repeat, currentTrack]);

  // Mantém os controlos do sistema ligados aos mesmos comandos do leitor.
  useEffect(() => {
    if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
    const session = navigator.mediaSession;
    if (!currentTrack) {
      session.metadata = null;
      session.playbackState = 'none';
      return;
    }

    session.metadata = new MediaMetadata({
      title: currentTrack.titulo,
      artist: currentTrack.artist_name || 'Artista',
      album: 'MuSon',
      artwork: currentTrack.capa_url
        ? [{ src: currentTrack.capa_url, sizes: '512x512', type: 'image/*' }]
        : [],
    });
    session.playbackState = isPlaying ? 'playing' : 'paused';

    const handlers: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
      ['play', () => { if (!isPlaying) togglePlay(); }],
      ['pause', () => { if (isPlaying) togglePlay(); }],
      ['nexttrack', next],
      ['previoustrack', prev],
      ['seekto', (details) => {
        if (details.seekTime !== undefined) seek(details.seekTime);
      }],
    ];
    for (const [action, handler] of handlers) {
      try { session.setActionHandler(action, handler); } catch { /* Ação não suportada pelo navegador. */ }
    }

    return () => {
      for (const [action] of handlers) {
        try { session.setActionHandler(action, null); } catch { /* Ação não suportada pelo navegador. */ }
      }
    };
  }, [currentTrack, isPlaying, togglePlay, next, prev, seek]);

  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentTrack || duration <= 0) return;
    const session = navigator.mediaSession;
    if ('setPositionState' in session) {
      try {
        session.setPositionState({ duration, playbackRate: 1, position: Math.min(currentTime, duration) });
      } catch { /* Alguns navegadores rejeitam estados de posição transitórios. */ }
    }
  }, [currentTrack, currentTime, duration]);

  return (
    <PlayerContext.Provider
      value={{
        currentTrack,
        queue,
        queueIndex,
        isPlaying,
        currentTime,
        duration,
        volume,
        isExpanded,
        shuffle,
        repeat,
        playTrack,
        togglePlay,
        next,
        prev,
        seek,
        setVolume,
        setExpanded,
        toggleShuffle,
        cycleRepeat,
        reorderQueue,
        removeFromQueue,
        addToQueue,
        stop,
      }}
    >
      {children}
    </PlayerContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function usePlayer() {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer deve ser usado dentro de PlayerProvider');
  return ctx;
}
