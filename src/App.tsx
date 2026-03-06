/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Heart, Trophy, Zap, Play, RotateCcw, Keyboard, MousePointer2, Star, CheckCircle2, Clock, Bomb, PlusCircle } from "lucide-react";
import { WORD_LIST, GAME_MODES, type GameMode, type Word } from "./constants";

type PowerUpType = "normal" | "slow" | "heal" | "clear";

interface FallingWordInstance extends Word {
  id: string;
  x: number;
  y: number;
  speed: number;
  isWarning: boolean;
  type: PowerUpType;
  swayOffset: number;
}

interface Particle {
  id: string;
  x: number;
  y: number;
  color: string;
  vx: number;
  vy: number;
}

// Sound Synthesis Utility
const playSound = (type: "whoosh" | "pop" | "alert") => {
  const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.connect(gain);
  gain.connect(ctx.destination);

  const now = ctx.currentTime;

  if (type === "whoosh") {
    osc.type = "triangle";
    osc.frequency.setValueAtTime(400, now);
    osc.frequency.exponentialRampToValueAtTime(100, now + 0.3);
    gain.gain.setValueAtTime(0.1, now);
    gain.gain.linearRampToValueAtTime(0, now + 0.3);
    osc.start(now);
    osc.stop(now + 0.3);
  } else if (type === "pop") {
    osc.type = "sine";
    osc.frequency.setValueAtTime(800, now);
    osc.frequency.exponentialRampToValueAtTime(400, now + 0.1);
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.linearRampToValueAtTime(0, now + 0.1);
    osc.start(now);
    osc.stop(now + 0.1);
  } else if (type === "alert") {
    osc.type = "square";
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.setValueAtTime(100, now + 0.1);
    gain.gain.setValueAtTime(0.1, now);
    gain.gain.linearRampToValueAtTime(0, now + 0.2);
    osc.start(now);
    osc.stop(now + 0.2);
  }
};

const StarBackground = () => {
  const stars = useRef(Array.from({ length: 50 }).map(() => ({
    id: Math.random(),
    x: Math.random() * 100,
    y: Math.random() * 100,
    size: Math.random() * 2 + 1,
    duration: Math.random() * 3 + 2,
  })));

  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden">
      {stars.current.map((star) => (
        <motion.div
          key={star.id}
          initial={{ opacity: 0.2 }}
          animate={{ opacity: [0.2, 0.8, 0.2] }}
          transition={{ duration: star.duration, repeat: Infinity, ease: "easeInOut" }}
          className="absolute bg-white rounded-full"
          style={{
            left: `${star.x}%`,
            top: `${star.y}%`,
            width: star.size,
            height: star.size,
            boxShadow: "0 0 5px rgba(255, 255, 255, 0.5)",
          }}
        />
      ))}
    </div>
  );
};

export default function App() {
  const [gameState, setGameState] = useState<"start" | "playing" | "gameover">("start");
  const [gameMode, setGameMode] = useState<GameMode>(GAME_MODES.SELECTION);
  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(3);
  const [level, setLevel] = useState(1);
  const [combo, setCombo] = useState(0);
  const [highScore, setHighScore] = useState(() => Number(localStorage.getItem("word-catcher-highscore") || 0));
  const [fallingWords, setFallingWords] = useState<FallingWordInstance[]>([]);
  const [selectedWordId, setSelectedWordId] = useState<string | null>(null);
  const [options, setOptions] = useState<string[]>([]);
  const [typingInput, setTypingInput] = useState("");
  const [particles, setParticles] = useState<Particle[]>([]);
  const [learnedWords, setLearnedWords] = useState<Set<string>>(new Set());
  const [correctCount, setCorrectCount] = useState(0);
  const [totalAttempts, setTotalAttempts] = useState(0);
  const [isSlowMo, setIsSlowMo] = useState(false);

  const lastSpawnTime = useRef(0);
  const requestRef = useRef<number>(null);
  const slowMoTimeout = useRef<NodeJS.Timeout | null>(null);

  // Initialize high score
  useEffect(() => {
    if (score > highScore) {
      setHighScore(score);
      localStorage.setItem("word-catcher-highscore", score.toString());
    }
  }, [score, highScore]);

  // Difficulty progression
  useEffect(() => {
    const newLevel = Math.floor(correctCount / 5) + 1;
    if (newLevel !== level) {
      setLevel(Math.min(newLevel, 10));
    }
  }, [correctCount, level]);

  const spawnWord = useCallback(() => {
    const randomWord = WORD_LIST[Math.floor(Math.random() * WORD_LIST.length)];
    const id = Math.random().toString(36).substr(2, 9);
    const x = Math.random() * 80 + 10;
    
    // Base speed logic
    let baseSpeed = (0.5 + level * 0.15) * (Math.random() * 0.5 + 0.75);
    baseSpeed /= 2; // Keep the half speed requested earlier
    
    const speed = isSlowMo ? baseSpeed * 0.5 : baseSpeed;

    // Power-up chance (10%)
    const rand = Math.random();
    let type: PowerUpType = "normal";
    if (rand < 0.1) {
      const types: PowerUpType[] = ["slow", "heal", "clear"];
      type = types[Math.floor(Math.random() * types.length)];
    }

    setFallingWords((prev) => [
      ...prev,
      { ...randomWord, id, x, y: -10, speed, isWarning: false, type, swayOffset: Math.random() * Math.PI * 2 },
    ]);
    
    playSound("whoosh");
  }, [level, isSlowMo]);

  const handleGameOver = useCallback(() => {
    setGameState("gameover");
    if (requestRef.current) cancelAnimationFrame(requestRef.current);
    if (slowMoTimeout.current) clearTimeout(slowMoTimeout.current);
    setIsSlowMo(false);
  }, []);

  const updateGame = useCallback((time: number) => {
    if (gameState !== "playing") return;

    const spawnInterval = Math.max(3000 - level * 200, 1200);
    const maxWords = Math.min(2 + Math.floor(level / 2), 6);

    if (time - lastSpawnTime.current > spawnInterval && fallingWords.length < maxWords) {
      spawnWord();
      lastSpawnTime.current = time;
    }

    setFallingWords((prev) => {
      const next = prev.map((w) => ({ 
        ...w, 
        y: w.y + w.speed,
        // Update speed if slow-mo state changed for existing words
        speed: isSlowMo ? w.speed * 0.98 : w.speed // Smooth transition or just keep it
      }));
      
      const filtered = next.filter((w) => {
        if (w.y > 100) {
          setLives((l) => {
            const newLives = l - 1;
            if (newLives <= 0) handleGameOver();
            return newLives;
          });
          playSound("alert");
          setCombo(0);
          if (selectedWordId === w.id) setSelectedWordId(null);
          return false;
        }
        return true;
      });

      return filtered.map(w => w.y > 85 ? { ...w, isWarning: true } : w);
    });

    requestRef.current = requestAnimationFrame(updateGame);
  }, [gameState, level, fallingWords.length, spawnWord, handleGameOver, selectedWordId, isSlowMo]);

  useEffect(() => {
    if (gameState === "playing") {
      requestRef.current = requestAnimationFrame(updateGame);
    }
    return () => {
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
    };
  }, [gameState, updateGame]);

  const createExplosion = (x: number, y: number) => {
    const newParticles = Array.from({ length: 15 }).map(() => ({
      id: Math.random().toString(36).substr(2, 9),
      x,
      y,
      color: ["#FBBF24", "#F59E0B", "#FCD34D", "#FFFFFF"][Math.floor(Math.random() * 4)],
      vx: (Math.random() - 0.5) * 2,
      vy: (Math.random() - 0.5) * 2,
    }));
    setParticles((prev) => [...prev, ...newParticles]);
    setTimeout(() => {
      setParticles((prev) => prev.filter(p => !newParticles.find(np => np.id === p.id)));
    }, 1000);
  };

  const applyPowerUp = (type: PowerUpType) => {
    if (type === "slow") {
      setIsSlowMo(true);
      if (slowMoTimeout.current) clearTimeout(slowMoTimeout.current);
      slowMoTimeout.current = setTimeout(() => setIsSlowMo(false), 5000);
    } else if (type === "heal") {
      setLives(l => Math.min(l + 1, 3));
    } else if (type === "clear") {
      fallingWords.forEach(w => {
        const comboBonus = Math.floor(combo / 5) * 5;
        setScore(s => s + 10 + comboBonus);
        createExplosion(w.x, w.y);
      });
      setFallingWords([]);
      setCorrectCount(c => c + fallingWords.length);
    }
  };

  const handleCorrect = (word: FallingWordInstance) => {
    playSound("pop");
    const comboBonus = Math.floor(combo / 5) * 5;
    setScore((s) => s + 10 + comboBonus);
    setCombo((c) => c + 1);
    setCorrectCount((c) => c + 1);
    setTotalAttempts((t) => t + 1);
    setLearnedWords((prev) => new Set(prev).add(word.en));
    createExplosion(word.x, word.y);
    
    if (word.type !== "normal") {
      applyPowerUp(word.type);
    }

    setFallingWords((prev) => prev.filter((w) => w.id !== word.id));
    setSelectedWordId(null);
    setTypingInput("");
  };

  const handleWrong = () => {
    setCombo(0);
    setTotalAttempts((t) => t + 1);
  };

  const onWordClick = (id: string) => {
    setSelectedWordId(id);
    const word = fallingWords.find((w) => w.id === id);
    if (word && gameMode === GAME_MODES.SELECTION) {
      const otherWords = WORD_LIST.filter((w) => w.zh !== word.zh)
        .sort(() => Math.random() - 0.5)
        .slice(0, 3)
        .map((w) => w.zh);
      setOptions([word.zh, ...otherWords].sort(() => Math.random() - 0.5));
    }
  };

  const onOptionClick = (option: string) => {
    const word = fallingWords.find((w) => w.id === selectedWordId);
    if (word) {
      if (option === word.zh) {
        handleCorrect(word);
      } else {
        handleWrong();
      }
    }
  };

  const onTypingSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const word = fallingWords.find((w) => w.id === selectedWordId);
    if (word) {
      const input = typingInput.trim().toLowerCase();
      if (input === word.zh || (word.pinyin && input === word.pinyin.toLowerCase())) {
        handleCorrect(word);
      } else {
        handleWrong();
      }
    }
  };

  const startGame = (mode: GameMode) => {
    setGameMode(mode);
    setGameState("playing");
    setScore(0);
    setLives(3);
    setLevel(1);
    setCombo(0);
    setFallingWords([]);
    setSelectedWordId(null);
    setLearnedWords(new Set());
    setCorrectCount(0);
    setTotalAttempts(0);
    setIsSlowMo(false);
    lastSpawnTime.current = performance.now();
  };

  const getCapsuleStyle = (word: FallingWordInstance) => {
    if (word.type !== "normal") return "bg-amber-400 text-slate-900 shadow-[0_0_20px_rgba(251,191,36,0.6)] border-amber-200";
    if (level <= 3) return "bg-blue-500/20 text-blue-300 border-blue-500/50 shadow-[0_0_15px_rgba(59,130,246,0.3)]";
    if (level <= 6) return "bg-emerald-500/20 text-emerald-300 border-emerald-500/50 shadow-[0_0_15px_rgba(16,185,129,0.3)]";
    if (level <= 9) return "bg-violet-500/20 text-violet-300 border-violet-500/50 shadow-[0_0_15px_rgba(139,92,246,0.3)]";
    return "bg-rose-500/20 text-rose-300 border-rose-500/50 shadow-[0_0_15px_rgba(244,63,94,0.3)]";
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#0F172A] via-[#1E1B4B] to-[#0F172A] text-white font-sans overflow-hidden selection:bg-amber-500/30">
      <StarBackground />
      
      <AnimatePresence mode="wait">
        {gameState === "start" && (
          <motion.div
            key="start"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9 }}
            className="relative z-10 flex flex-col items-center justify-center min-h-screen p-6 text-center"
          >
            <motion.div
              animate={{ rotate: [0, -3, 3, 0], scale: [1, 1.02, 1] }}
              transition={{ repeat: Infinity, duration: 5 }}
              className="mb-8"
            >
              <div className="relative inline-block">
                <h1 className="text-7xl md:text-9xl font-black tracking-tighter bg-gradient-to-br from-amber-300 via-orange-500 to-rose-600 bg-clip-text text-transparent drop-shadow-[0_10px_10px_rgba(0,0,0,0.5)]">
                  单词捕手
                </h1>
                <span className="absolute -top-6 -right-10 text-5xl animate-bounce">🎯</span>
              </div>
            </motion.div>

            <p className="text-slate-300 text-lg mb-12 max-w-md font-medium">
              在繁星点点的夜空下，捕捉坠落的词汇。
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8 w-full max-w-2xl">
              <button
                onClick={() => startGame(GAME_MODES.SELECTION)}
                className="group relative p-10 bg-white/5 backdrop-blur-md border border-white/10 rounded-[2.5rem] hover:border-amber-500/50 transition-all duration-500 hover:bg-white/10"
              >
                <div className="absolute inset-0 bg-gradient-to-br from-amber-500/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity rounded-[2.5rem]" />
                <MousePointer2 className="w-14 h-14 mb-4 text-amber-400 group-hover:scale-110 transition-transform" />
                <h3 className="text-3xl font-bold mb-2">选择模式</h3>
                <p className="text-slate-400 text-sm">点击单词，从选项中选出正确答案。</p>
              </button>

              <button
                onClick={() => startGame(GAME_MODES.TYPING)}
                className="group relative p-10 bg-white/5 backdrop-blur-md border border-white/10 rounded-[2.5rem] hover:border-blue-500/50 transition-all duration-500 hover:bg-white/10"
              >
                <div className="absolute inset-0 bg-gradient-to-br from-blue-500/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity rounded-[2.5rem]" />
                <Keyboard className="w-14 h-14 mb-4 text-blue-400 group-hover:scale-110 transition-transform" />
                <h3 className="text-3xl font-bold mb-2">打字模式</h3>
                <p className="text-slate-400 text-sm">点击单词，输入中文或拼音并回车。</p>
              </button>
            </div>

            <div className="mt-16 flex items-center gap-3 text-slate-400 bg-black/20 px-6 py-2 rounded-full border border-white/5">
              <Trophy className="w-5 h-5 text-amber-500" />
              <span className="font-mono font-bold tracking-wider">HIGHSCORE: {highScore}</span>
            </div>
          </motion.div>
        )}

        {gameState === "playing" && (
          <motion.div
            key="playing"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="relative h-screen w-full flex flex-col z-10"
          >
            {/* HUD - Fixed Top */}
            <div className="p-6 flex justify-between items-center z-50">
              <div className="flex items-center gap-6">
                <div className="flex items-center gap-4 bg-black/40 backdrop-blur-xl px-5 py-3 rounded-2xl border border-white/10">
                  <div className="flex items-center gap-1.5">
                    {Array.from({ length: 3 }).map((_, i) => (
                      <motion.div
                        key={i}
                        animate={i < lives ? { scale: [1, 1.2, 1] } : {}}
                        transition={{ repeat: i < lives ? Infinity : 0, duration: 2 }}
                      >
                        <Heart
                          className={`w-7 h-7 ${i < lives ? "text-rose-500 fill-rose-500 drop-shadow-[0_0_8px_rgba(244,63,94,0.6)]" : "text-slate-700"}`}
                        />
                      </motion.div>
                    ))}
                  </div>
                  <div className="w-px h-8 bg-white/10" />
                  <div className="flex items-center gap-2">
                    <Zap className="w-6 h-6 text-amber-400" />
                    <span className="font-mono font-black text-2xl">LV.{level}</span>
                  </div>
                </div>
                
                <AnimatePresence>
                  {combo > 1 && (
                    <motion.div
                      initial={{ x: -20, opacity: 0 }}
                      animate={{ x: 0, opacity: 1 }}
                      exit={{ x: -20, opacity: 0 }}
                      className="flex items-center gap-2 bg-gradient-to-r from-orange-500 to-rose-500 text-white px-4 py-2 rounded-xl font-black italic shadow-lg"
                    >
                      <Star className="w-5 h-5 fill-white" />
                      <span>COMBO x{combo}</span>
                    </motion.div>
                  )}
                </AnimatePresence>

                {isSlowMo && (
                  <motion.div
                    animate={{ opacity: [0.5, 1, 0.5] }}
                    transition={{ repeat: Infinity, duration: 1 }}
                    className="flex items-center gap-2 bg-blue-500 text-white px-4 py-2 rounded-xl font-bold shadow-lg"
                  >
                    <Clock className="w-5 h-5" />
                    <span>SLOW MO</span>
                  </motion.div>
                )}
              </div>

              <div className="bg-black/40 backdrop-blur-xl px-8 py-3 rounded-2xl border border-white/10 text-right min-w-[160px]">
                <div className="text-slate-400 text-xs font-black uppercase tracking-[0.2em] mb-1">Score</div>
                <div className="text-4xl font-black font-mono text-amber-400 drop-shadow-[0_0_10px_rgba(251,191,36,0.4)]">
                  {score.toLocaleString()}
                </div>
              </div>
            </div>

            {/* Game Area */}
            <div className="flex-grow relative overflow-hidden">
              <AnimatePresence>
                {fallingWords.map((word) => (
                  <motion.div
                    key={word.id}
                    initial={{ scale: 0.5, opacity: 0 }}
                    animate={{
                      scale: 1,
                      opacity: 1,
                      top: `${word.y}%`,
                      left: `${word.x}%`,
                    }}
                    exit={{ scale: 1.5, opacity: 0 }}
                    onClick={() => onWordClick(word.id)}
                    className={`absolute -translate-x-1/2 cursor-pointer select-none px-6 py-3 rounded-full font-black text-2xl transition-all duration-300 border-2 capsule-sway ${
                      selectedWordId === word.id
                        ? "bg-white text-slate-900 shadow-[0_0_30px_rgba(255,255,255,0.8)] scale-125 z-40 border-white"
                        : word.isWarning
                        ? "bg-rose-600 text-white border-rose-400 animate-pulse z-10"
                        : getCapsuleStyle(word)
                    }`}
                    style={{
                      animationDelay: `${word.swayOffset}s`,
                    }}
                  >
                    <div className="flex items-center gap-2">
                      {word.type === "slow" && <Clock className="w-5 h-5" />}
                      {word.type === "heal" && <PlusCircle className="w-5 h-5" />}
                      {word.type === "clear" && <Bomb className="w-5 h-5" />}
                      {word.en}
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>

              {/* Particles */}
              {particles.map((p) => (
                <motion.div
                  key={p.id}
                  initial={{ x: `${p.x}%`, y: `${p.y}%`, scale: 1, opacity: 1 }}
                  animate={{
                    x: `${p.x + p.vx * 10}%`,
                    y: `${p.y + p.vy * 10}%`,
                    scale: 0,
                    opacity: 0,
                  }}
                  transition={{ duration: 0.8, ease: "easeOut" }}
                  className="absolute w-3 h-3 rounded-full z-50"
                  style={{ backgroundColor: p.color, boxShadow: `0 0 10px ${p.color}` }}
                />
              ))}
            </div>

            {/* Input Area - Glassmorphism */}
            <div className="h-56 bg-black/40 backdrop-blur-2xl border-t border-white/10 p-8 flex items-center justify-center">
              {!selectedWordId ? (
                <motion.div 
                  animate={{ y: [0, -5, 0] }}
                  transition={{ repeat: Infinity, duration: 2 }}
                  className="text-slate-400 font-bold flex flex-col items-center gap-3"
                >
                  <MousePointer2 className="w-8 h-8 text-amber-500" />
                  <span className="tracking-widest uppercase text-sm">请点击下落的单词进行捕获</span>
                </motion.div>
              ) : (
                <div className="w-full max-w-3xl">
                  {gameMode === GAME_MODES.SELECTION ? (
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
                      {options.map((opt, i) => (
                        <motion.button
                          key={i}
                          whileHover={{ scale: 1.05, y: -5 }}
                          whileTap={{ scale: 0.95 }}
                          onClick={() => onOptionClick(opt)}
                          className="bg-white/5 hover:bg-amber-500 hover:text-slate-900 border border-white/10 rounded-2xl py-5 font-black text-lg transition-all shadow-lg"
                        >
                          {opt}
                        </motion.button>
                      ))}
                    </div>
                  ) : (
                    <form onSubmit={onTypingSubmit} className="flex gap-6">
                      <input
                        autoFocus
                        type="text"
                        value={typingInput}
                        onChange={(e) => setTypingInput(e.target.value)}
                        placeholder="输入中文或拼音..."
                        className="flex-grow bg-white/5 border-2 border-white/10 rounded-3xl px-8 py-5 text-2xl font-black focus:border-amber-500 focus:bg-white/10 outline-none transition-all placeholder:text-slate-600"
                      />
                      <button
                        type="submit"
                        className="bg-amber-500 hover:bg-amber-400 text-slate-900 px-12 rounded-3xl font-black text-xl transition-all shadow-[0_0_20px_rgba(245,158,11,0.4)]"
                      >
                        捕获
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        )}

        {gameState === "gameover" && (
          <motion.div
            key="gameover"
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            className="flex flex-col items-center justify-center min-h-screen p-6 z-10"
          >
            <div className="bg-black/40 border border-white/10 rounded-[4rem] p-16 w-full max-w-4xl backdrop-blur-3xl shadow-2xl">
              <h2 className="text-7xl font-black mb-12 text-center bg-gradient-to-r from-rose-500 to-orange-500 bg-clip-text text-transparent">任务结束</h2>
              
              <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mb-16">
                <div className="bg-white/5 p-8 rounded-[2.5rem] text-center border border-white/10">
                  <div className="text-slate-400 text-xs font-black uppercase tracking-widest mb-3">最终得分</div>
                  <div className="text-5xl font-black text-amber-400">{score.toLocaleString()}</div>
                </div>
                <div className="bg-white/5 p-8 rounded-[2.5rem] text-center border border-white/10">
                  <div className="text-slate-400 text-xs font-black uppercase tracking-widest mb-3">捕获精度</div>
                  <div className="text-5xl font-black text-blue-400">
                    {totalAttempts > 0 ? Math.round((correctCount / totalAttempts) * 100) : 0}%
                  </div>
                </div>
                <div className="bg-white/5 p-8 rounded-[2.5rem] text-center border border-white/10">
                  <div className="text-slate-400 text-xs font-black uppercase tracking-widest mb-3">掌握词汇</div>
                  <div className="text-5xl font-black text-emerald-400">{learnedWords.size}</div>
                </div>
              </div>

              <div className="mb-16">
                <h3 className="text-slate-300 text-sm font-black uppercase tracking-[0.3em] mb-6 flex items-center gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                  已捕获的词汇库
                </h3>
                <div className="flex flex-wrap gap-3 max-h-60 overflow-y-auto pr-4 custom-scrollbar">
                  {Array.from(learnedWords).map((w) => (
                    <span key={w} className="bg-white/5 px-4 py-2 rounded-xl text-sm font-bold text-slate-300 border border-white/5">
                      {w}
                    </span>
                  ))}
                  {learnedWords.size === 0 && <span className="text-slate-600 italic">尚未捕获任何单词</span>}
                </div>
              </div>

              <div className="flex flex-col md:flex-row gap-6">
                <button
                  onClick={() => setGameState("start")}
                  className="flex-grow flex items-center justify-center gap-3 bg-white/5 hover:bg-white/10 text-white py-6 rounded-3xl font-black text-xl transition-all border border-white/10"
                >
                  <RotateCcw className="w-6 h-6" />
                  返回基地
                </button>
                <button
                  onClick={() => startGame(gameMode)}
                  className="flex-grow flex items-center justify-center gap-3 bg-amber-500 hover:bg-amber-400 text-slate-900 py-6 rounded-3xl font-black text-xl transition-all shadow-[0_10px_30px_rgba(245,158,11,0.3)]"
                >
                  <Play className="w-6 h-6 fill-slate-900" />
                  再次出发
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <style>{`
        @keyframes sway {
          0%, 100% { transform: translateX(-50%) rotate(-2deg); }
          50% { transform: translateX(-45%) rotate(2deg); }
        }
        .capsule-sway {
          animation: sway 3s ease-in-out infinite;
        }
        .custom-scrollbar::-webkit-scrollbar {
          width: 8px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: rgba(255, 255, 255, 0.02);
          border-radius: 20px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: rgba(255, 255, 255, 0.1);
          border-radius: 20px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: rgba(255, 255, 255, 0.2);
        }
      `}</style>
    </div>
  );
}
