/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { 
  MessageSquare, Plus, Send, Mic, MicOff, Volume2, VolumeX, Pause, Play, Square, 
  Trash2, Edit2, Copy, Check, RotateCcw, Menu, X, Sun, Moon, 
  Sparkles, Code, Download, Settings, ChevronRight, AlertCircle, RefreshCw,
  LogOut, User as UserIcon, Lock, Mail, Eye, EyeOff, ShieldCheck
} from 'lucide-react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { auth } from './firebase';
import { 
  onAuthStateChanged, 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword, 
  signInWithPopup,
  GoogleAuthProvider,
  signOut, 
  sendPasswordResetEmail,
  updateProfile,
  User 
} from 'firebase/auth';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

interface ChatSession {
  id: string;
  userId: string;
  title: string;
  messages: Message[];
  updatedAt: number;
  model?: string;
}

interface AIModel {
  id: string;
  name: string;
  description: string;
}

export default function App() {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  
  // Auth Form State
  const [authView, setAuthView] = useState<'login' | 'signup' | 'forgot'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuccessMsg, setAuthSuccessMsg] = useState<string | null>(null);
  const [isAuthSubmitting, setIsAuthSubmitting] = useState(false);

  // Chat State
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>('');
  const [inputMessage, setInputMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(true);
  const [models, setModels] = useState<AIModel[]>([]);
  const [selectedModel, setSelectedModel] = useState('gemini-3.5-flash-lite');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  
  // Voice Conversation features
  const [isListening, setIsListening] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [speechLang, setSpeechLang] = useState('en-IN');
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [isPausedSpeech, setIsPausedSpeech] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<any>(null);
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);

  const activeSession = sessions.find(s => s.id === activeSessionId) || sessions[0];

  // Auth State Observer
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      setAuthLoading(false);
    });
    return () => unsubscribe();
  }, []);

  // Fetch models and speech voices
  useEffect(() => {
    fetch('/api/models')
      .then(res => res.json())
      .then(data => {
        if (data.models) setModels(data.models);
      })
      .catch(err => console.error('Failed to fetch models', err));

    if ('speechSynthesis' in window) {
      const loadVoices = () => {
        voicesRef.current = window.speechSynthesis.getVoices();
      };
      loadVoices();
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }
  }, []);

  // Load chat sessions from MongoDB Atlas backend
  useEffect(() => {
    if (!currentUser) {
      setSessions([]);
      setActiveSessionId('');
      return;
    }

    const fetchChats = async () => {
      try {
        const res = await fetch(`/api/conversations?userId=${currentUser.uid}`);
        const data = await res.json();
        if (res.ok && data.conversations) {
          const loadedChats: ChatSession[] = data.conversations.map((c: any) => ({
            id: c._id || c.id,
            userId: c.userId,
            title: c.title || 'New Conversation',
            messages: c.messages || [],
            updatedAt: c.updatedAt || Date.now(),
            model: c.model || 'gemini-3.5-flash-lite'
          }));

          if (loadedChats.length > 0) {
            setSessions(loadedChats);
            setActiveSessionId(loadedChats[0].id);
          } else {
            const createRes = await fetch('/api/conversations', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                userId: currentUser.uid,
                title: 'New Conversation',
                model: selectedModel
              })
            });
            const createData = await createRes.json();
            if (createRes.ok) {
              const freshSession: ChatSession = {
                id: createData._id || createData.id,
                userId: currentUser.uid,
                title: 'New Conversation',
                messages: [],
                updatedAt: Date.now(),
                model: selectedModel
              };
              setSessions([freshSession]);
              setActiveSessionId(freshSession.id);
            }
          }
        }
      } catch (err) {
        console.error('Error fetching chats from MongoDB Atlas:', err);
      }
    };

    fetchChats();
  }, [currentUser]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeSession?.messages, isLoading]);

  // Speech Recognition setup
  useEffect(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = speechLang;

      recognition.onstart = () => {
        setIsListening(true);
        setErrorBanner(null);
      };

      recognition.onresult = (event: any) => {
        let interim = '';
        let final = '';
        for (let i = event.resultIndex; i < event.results.length; ++i) {
          if (event.results[i].isFinal) {
            final += event.results[i][0].transcript;
          } else {
            interim += event.results[i][0].transcript;
          }
        }
        const text = final || interim;
        if (text) setInputMessage(text);
      };

      recognition.onerror = (event: any) => {
        console.error('Speech recognition error:', event.error);
        setIsListening(false);
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setErrorBanner('Microphone permission was blocked. Please allow microphone access in your browser settings.');
        } else if (event.error === 'no-speech') {
          // Ignore
        } else {
          setErrorBanner(`Voice input error: ${event.error}`);
        }
      };

      recognition.onend = () => setIsListening(false);
      recognitionRef.current = recognition;
    }
  }, [speechLang]);

  const toggleListening = () => {
    if (!recognitionRef.current) {
      alert('Speech recognition is not supported in this browser. Please use Google Chrome or Microsoft Edge.');
      return;
    }
    if (isListening) {
      recognitionRef.current.stop();
    } else {
      try {
        setErrorBanner(null);
        recognitionRef.current.lang = speechLang;
        recognitionRef.current.start();
      } catch (e) {
        console.error(e);
        setErrorBanner('Could not start microphone. Please check browser permissions.');
      }
    }
  };

  const speakMessage = (text: string, id: string) => {
    if (!('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;

    if (speakingMessageId === id) {
      if (synth.speaking) {
        if (isPausedSpeech) {
          synth.resume();
          setIsPausedSpeech(false);
          return;
        } else {
          synth.pause();
          setIsPausedSpeech(true);
          return;
        }
      }
    }

    synth.cancel();
    setIsPausedSpeech(false);

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.0;
    utterance.pitch = 1.0;

    const voices = voicesRef.current;
    const preferredVoice = voices.find(v => v.lang.includes(speechLang) && v.name.includes('Natural')) ||
                           voices.find(v => v.lang.includes(speechLang)) ||
                           voices.find(v => v.lang.startsWith('en')) ||
                           voices[0];
    if (preferredVoice) utterance.voice = preferredVoice;

    utterance.onend = () => {
      setSpeakingMessageId(null);
      setIsPausedSpeech(false);
    };
    utterance.onerror = () => {
      setSpeakingMessageId(null);
      setIsPausedSpeech(false);
    };

    setSpeakingMessageId(id);
    synth.speak(utterance);
  };

  const stopSpeaking = () => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      setSpeakingMessageId(null);
      setIsPausedSpeech(false);
    }
  };

  // Auth Handlers
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      setAuthError('Please enter both email and password.');
      return;
    }
    setAuthError(null);
    setIsAuthSubmitting(true);

    try {
      await signInWithEmailAndPassword(auth, email, password);
      setEmail('');
      setPassword('');
    } catch (err: any) {
      console.error(err);
      let msg = err.message || 'Login failed';
      if (msg.includes('operation-not-allowed')) {
        msg = 'Email/Password sign-in is not enabled in your Firebase Console. Please use Google Sign-in below.';
      } else if (msg.includes('user-not-found') || msg.includes('wrong-password') || msg.includes('invalid-credential')) {
        msg = 'Invalid email or password. Please check your credentials.';
      }
      setAuthError(msg);
    } finally {
      setIsAuthSubmitting(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName || !email || !password || !confirmPassword) {
      setAuthError('Please fill in all fields.');
      return;
    }
    if (password !== confirmPassword) {
      setAuthError('Passwords do not match.');
      return;
    }
    if (password.length < 6) {
      setAuthError('Password must be at least 6 characters long.');
      return;
    }

    setAuthError(null);
    setIsAuthSubmitting(true);

    try {
      const userCredential = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(userCredential.user, { displayName: fullName });
      setCurrentUser({ ...userCredential.user, displayName: fullName });
      setEmail('');
      setPassword('');
      setConfirmPassword('');
      setFullName('');
    } catch (err: any) {
      console.error(err);
      let msg = err.message || 'Signup failed';
      if (msg.includes('operation-not-allowed')) {
        msg = 'Email/Password sign-in is not enabled in your Firebase Console. Please use Google Sign-in below.';
      } else if (msg.includes('email-already-in-use')) {
        msg = 'This email is already registered. Please login instead.';
      }
      setAuthError(msg);
    } finally {
      setIsAuthSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setIsAuthSubmitting(true);
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
    } catch (err: any) {
      console.error(err);
      setAuthError(err.message || 'Google sign-in failed');
    } finally {
      setIsAuthSubmitting(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) {
      setAuthError('Please enter your email address to reset password.');
      return;
    }
    setAuthError(null);
    setAuthSuccessMsg(null);
    setIsAuthSubmitting(true);

    try {
      await sendPasswordResetEmail(auth, email);
      setAuthSuccessMsg('Password reset email sent! Check your inbox.');
    } catch (err: any) {
      setAuthError(err.message || 'Failed to send password reset email.');
    } finally {
      setIsAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    stopSpeaking();
    try {
      await signOut(auth);
    } catch (err) {
      console.error(err);
    }
  };

  // Chat Actions synced with MongoDB Atlas
  const createNewChat = async () => {
    if (!currentUser) return;
    stopSpeaking();

    try {
      const res = await fetch('/api/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: currentUser.uid,
          title: 'New Conversation',
          model: selectedModel
        })
      });
      const data = await res.json();
      if (res.ok) {
        const newSession: ChatSession = {
          id: data._id || data.id,
          userId: currentUser.uid,
          title: data.title || 'New Conversation',
          messages: [],
          updatedAt: Date.now(),
          model: selectedModel
        };
        setSessions(prev => [newSession, ...prev]);
        setActiveSessionId(newSession.id);
        setInputMessage('');
        setErrorBanner(null);
        setSidebarOpen(false);
      }
    } catch (err) {
      console.error('Failed to create chat in MongoDB:', err);
    }
  };

  const deleteSession = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    stopSpeaking();
    try {
      await fetch(`/api/conversations/${id}?userId=${currentUser?.uid}`, {
        method: 'DELETE'
      });
    } catch (err) {
      console.error('Failed to delete chat', err);
    }

    const updated = sessions.filter(s => s.id !== id);
    if (updated.length === 0 && currentUser) {
      createNewChat();
    } else {
      setSessions(updated);
      if (activeSessionId === id && updated.length > 0) {
        setActiveSessionId(updated[0].id);
      }
    }
  };

  const clearCurrentChat = async () => {
    stopSpeaking();
    if (!activeSession) return;

    const updatedMessages: Message[] = [];
    const updatedTitle = 'New Conversation';

    setSessions(prev => prev.map(s => {
      if (s.id === activeSessionId) {
        return { ...s, messages: updatedMessages, title: updatedTitle, updatedAt: Date.now() };
      }
      return s;
    }));

    try {
      await fetch(`/api/conversations/${activeSessionId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: currentUser?.uid,
          messages: updatedMessages,
          title: updatedTitle
        })
      });
    } catch (e) {
      console.error(e);
    }
    setErrorBanner(null);
  };

  const handleSendMessage = async (textToSend?: string) => {
    const text = textToSend || inputMessage;
    if (!text.trim() || isLoading || !currentUser) return;

    stopSpeaking();

    const userMessage: Message = {
      id: 'msg-' + Date.now(),
      role: 'user',
      content: text.trim(),
      timestamp: Date.now()
    };

    const isFirstMessage = activeSession.messages.length === 0;
    const autoTitle = isFirstMessage 
      ? (text.length > 28 ? text.substring(0, 28) + '...' : text)
      : activeSession.title;

    const updatedMessages = [...activeSession.messages, userMessage];

    setSessions(prev => prev.map(s => {
      if (s.id === activeSessionId) {
        return {
          ...s,
          title: autoTitle,
          messages: updatedMessages,
          updatedAt: Date.now()
        };
      }
      return s;
    }));

    if (!textToSend) setInputMessage('');
    setIsLoading(true);
    setErrorBanner(null);

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          history: activeSession.messages.map(m => ({ role: m.role, content: m.content })),
          model: selectedModel
        })
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to get response from AI');

      const assistantMsgId = 'msg-' + (Date.now() + 1);
      const assistantMessage: Message = {
        id: assistantMsgId,
        role: 'assistant',
        content: data.reply,
        timestamp: Date.now()
      };

      const finalMessages = [...updatedMessages, assistantMessage];

      setSessions(prev => prev.map(s => {
        if (s.id === activeSessionId) {
          return {
            ...s,
            messages: finalMessages,
            updatedAt: Date.now()
          };
        }
        return s;
      }));

      await fetch(`/api/conversations/${activeSessionId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: currentUser.uid,
          messages: finalMessages,
          title: autoTitle
        })
      });

      if (autoSpeak) {
        speakMessage(data.reply, assistantMsgId);
      }

    } catch (err: any) {
      console.error(err);
      let errMsg = err.message || 'Network error occurred. Please try again.';
      if (errMsg.includes('Rate limit') || errMsg.includes('429') || errMsg.includes('quota')) {
        errMsg = `Rate limit exceeded for model (${selectedModel}). Switching back to Gemini 3.5 Flash Lite is recommended.`;
        setSelectedModel('gemini-3.5-flash-lite');
      }
      setErrorBanner(errMsg);
    } finally {
      setIsLoading(false);
    }
  };

  const regenerateLastResponse = async () => {
    if (activeSession.messages.length === 0 || isLoading || !currentUser) return;
    
    stopSpeaking();
    const msgs = [...activeSession.messages];
    let lastUserIndex = -1;
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].role === 'user') {
        lastUserIndex = i;
        break;
      }
    }

    if (lastUserIndex === -1) return;

    const userText = msgs[lastUserIndex].content;
    const historyBefore = msgs.slice(0, lastUserIndex);

    setSessions(prev => prev.map(s => {
      if (s.id === activeSessionId) {
        return {
          ...s,
          messages: historyBefore.concat([msgs[lastUserIndex]]),
          updatedAt: Date.now()
        };
      }
      return s;
    }));

    setIsLoading(true);
    setErrorBanner(null);

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: userText,
          history: historyBefore.map(m => ({ role: m.role, content: m.content })),
          model: selectedModel
        })
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Failed to regenerate');

      const assistantMsgId = 'msg-' + Date.now();
      const assistantMessage: Message = {
        id: assistantMsgId,
        role: 'assistant',
        content: data.reply,
        timestamp: Date.now()
      };

      const finalMessages = historyBefore.concat([msgs[lastUserIndex], assistantMessage]);

      setSessions(prev => prev.map(s => {
        if (s.id === activeSessionId) {
          return {
            ...s,
            messages: finalMessages,
            updatedAt: Date.now()
          };
        }
        return s;
      }));

      await fetch(`/api/conversations/${activeSessionId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: currentUser.uid,
          messages: finalMessages
        })
      });

      if (autoSpeak) {
        speakMessage(data.reply, assistantMsgId);
      }
    } catch (err: any) {
      setErrorBanner(err.message || 'Regeneration failed');
    } finally {
      setIsLoading(false);
    }
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const exportChatAsMarkdown = () => {
    if (activeSession.messages.length === 0) return;
    const content = activeSession.messages
      .map(m => `### ${m.role === 'user' ? 'You' : 'MOBIX'}\n\n${m.content}\n\n`)
      .join('---\n\n');
    
    const blob = new Blob([content], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeSession.title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderMarkdown = (content: string) => {
    try {
      const rawHtml = marked.parse(content, { async: false }) as string;
      const cleanHtml = DOMPurify.sanitize(rawHtml);
      return { __html: cleanHtml };
    } catch (e) {
      return { __html: content };
    }
  };

  if (authLoading) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#0d1117] text-white">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-indigo-500 to-cyan-500 flex items-center justify-center font-black text-2xl animate-pulse shadow-lg shadow-indigo-500/30">
            M
          </div>
          <p className="text-sm text-slate-400 font-medium">Loading MOBIX...</p>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <div className="flex min-h-screen w-screen items-center justify-center bg-[#0d1117] text-slate-100 p-4">
        <div className="w-full max-w-md space-y-6 bg-[#161b22] border border-[#30363d] p-8 rounded-3xl shadow-2xl shadow-black/80">
          
          <div className="text-center space-y-2">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-tr from-indigo-500 to-cyan-500 flex items-center justify-center text-white text-2xl font-black shadow-xl shadow-indigo-500/30">
              M
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-white">MOBIX AI Assistant</h1>
            <p className="text-xs text-slate-400">
              {authView === 'login' && 'Sign in to access your MongoDB-synced AI chats'}
              {authView === 'signup' && 'Create your MOBIX account'}
              {authView === 'forgot' && 'Reset your password'}
            </p>
          </div>

          {authError && (
            <div className="bg-red-500/10 border border-red-500/20 text-red-400 p-3 rounded-xl text-xs flex items-start gap-2">
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          {authSuccessMsg && (
            <div className="bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 p-3 rounded-xl text-xs flex items-center gap-2">
              <ShieldCheck size={16} className="shrink-0" />
              <span>{authSuccessMsg}</span>
            </div>
          )}

          {authView !== 'forgot' && (
            <div className="space-y-3">
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={isAuthSubmitting}
                className="w-full py-3 px-4 rounded-xl bg-[#21262d] hover:bg-[#30363d] text-white font-semibold text-sm transition flex items-center justify-center gap-2.5 border border-[#30363d] shadow-md cursor-pointer disabled:opacity-50"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
                </svg>
                <span>Continue with Google</span>
              </button>

              <div className="flex items-center gap-3 my-4">
                <div className="flex-1 h-px bg-[#30363d]" />
                <span className="text-[11px] text-slate-500 uppercase tracking-wider">or email</span>
                <div className="flex-1 h-px bg-[#30363d]" />
              </div>
            </div>
          )}

          {authView === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">Email Address</label>
                <div className="relative flex items-center">
                  <Mail size={16} className="absolute left-3.5 text-slate-500" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full bg-[#0d1117] border border-[#30363d] rounded-xl px-3.5 py-3 pl-10 text-sm outline-none focus:border-indigo-500 text-slate-100 placeholder:text-slate-600"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-300">Password</label>
                  <button
                    type="button"
                    onClick={() => { setAuthError(null); setAuthSuccessMsg(null); setAuthView('forgot'); }}
                    className="text-xs text-indigo-400 hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative flex items-center">
                  <Lock size={16} className="absolute left-3.5 text-slate-500" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full bg-[#0d1117] border border-[#30363d] rounded-xl px-3.5 py-3 pl-10 pr-10 text-sm outline-none focus:border-indigo-500 text-slate-100 placeholder:text-slate-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3.5 text-slate-500 hover:text-slate-300"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isAuthSubmitting}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 active:scale-[0.98] text-white font-semibold text-sm transition shadow-lg shadow-indigo-600/30 cursor-pointer disabled:opacity-50"
              >
                {isAuthSubmitting ? 'Signing in...' : 'Sign In with Email'}
              </button>

              <div className="text-center pt-2 text-xs text-slate-400">
                Don't have an account?{' '}
                <button
                  type="button"
                  onClick={() => { setAuthError(null); setAuthSuccessMsg(null); setAuthView('signup'); }}
                  className="text-indigo-400 font-semibold hover:underline"
                >
                  Create account
                </button>
              </div>
            </form>
          )}

          {authView === 'signup' && (
            <form onSubmit={handleSignup} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">Full Name</label>
                <div className="relative flex items-center">
                  <UserIcon size={16} className="absolute left-3.5 text-slate-500" />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="John Doe"
                    className="w-full bg-[#0d1117] border border-[#30363d] rounded-xl px-3.5 py-3 pl-10 text-sm outline-none focus:border-indigo-500 text-slate-100 placeholder:text-slate-600"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">Email Address</label>
                <div className="relative flex items-center">
                  <Mail size={16} className="absolute left-3.5 text-slate-500" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full bg-[#0d1117] border border-[#30363d] rounded-xl px-3.5 py-3 pl-10 text-sm outline-none focus:border-indigo-500 text-slate-100 placeholder:text-slate-600"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">Password</label>
                <div className="relative flex items-center">
                  <Lock size={16} className="absolute left-3.5 text-slate-500" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className="w-full bg-[#0d1117] border border-[#30363d] rounded-xl px-3.5 py-3 pl-10 pr-10 text-sm outline-none focus:border-indigo-500 text-slate-100 placeholder:text-slate-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3.5 text-slate-500 hover:text-slate-300"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">Confirm Password</label>
                <div className="relative flex items-center">
                  <Lock size={16} className="absolute left-3.5 text-slate-500" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full bg-[#0d1117] border border-[#30363d] rounded-xl px-3.5 py-3 pl-10 text-sm outline-none focus:border-indigo-500 text-slate-100 placeholder:text-slate-600"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isAuthSubmitting}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 active:scale-[0.98] text-white font-semibold text-sm transition shadow-lg shadow-indigo-600/30 cursor-pointer disabled:opacity-50"
              >
                {isAuthSubmitting ? 'Creating account...' : 'Create Account'}
              </button>

              <div className="text-center pt-2 text-xs text-slate-400">
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => { setAuthError(null); setAuthSuccessMsg(null); setAuthView('login'); }}
                  className="text-indigo-400 font-semibold hover:underline"
                >
                  Sign in
                </button>
              </div>
            </form>
          )}

          {authView === 'forgot' && (
            <form onSubmit={handleForgotPassword} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">Enter your email address</label>
                <div className="relative flex items-center">
                  <Mail size={16} className="absolute left-3.5 text-slate-500" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full bg-[#0d1117] border border-[#30363d] rounded-xl px-3.5 py-3 pl-10 text-sm outline-none focus:border-indigo-500 text-slate-100 placeholder:text-slate-600"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isAuthSubmitting}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 active:scale-[0.98] text-white font-semibold text-sm transition shadow-lg shadow-indigo-600/30 cursor-pointer disabled:opacity-50"
              >
                {isAuthSubmitting ? 'Sending reset link...' : 'Send Password Reset Email'}
              </button>

              <div className="text-center pt-2 text-xs text-slate-400">
                Remember your password?{' '}
                <button
                  type="button"
                  onClick={() => { setAuthError(null); setAuthSuccessMsg(null); setAuthView('login'); }}
                  className="text-indigo-400 font-semibold hover:underline"
                >
                  Sign in
                </button>
              </div>
            </form>
          )}

        </div>
      </div>
    );
  }

  return (
    <div className={`flex h-screen w-screen overflow-hidden font-sans select-none md:select-auto ${darkMode ? 'bg-[#0d1117] text-slate-100' : 'bg-slate-50 text-slate-900'}`}>
      
      {sidebarOpen && (
        <div 
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs md:hidden transition-opacity"
        />
      )}

      {/* Sidebar Template Style */}
      <aside className={`fixed inset-y-0 left-0 z-50 flex flex-col w-72 md:w-76 border-r transition-transform duration-300 ease-in-out md:static md:translate-x-0 ${
        sidebarOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'
      } ${darkMode ? 'bg-[#161b22] border-[#30363d]' : 'bg-white border-slate-200'}`}>
        
        <div className="p-4 flex items-center justify-between border-b border-inherit shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-500 to-cyan-500 flex items-center justify-center text-white font-black shadow-md shadow-indigo-500/20 text-lg">
              M
            </div>
            <div>
              <h1 className="font-bold text-base tracking-wide text-white">MOBIX</h1>
              <span className="text-[10px] uppercase font-semibold tracking-wider text-cyan-400">Template UI</span>
            </div>
          </div>
          <button 
            onClick={() => setSidebarOpen(false)}
            className="md:hidden p-2 rounded-xl text-slate-400 hover:bg-[#21262d] active:scale-95 transition"
          >
            <X size={20} />
          </button>
        </div>

        <div className="p-3 shrink-0">
          <button 
            onClick={createNewChat}
            className="w-full flex items-center justify-center gap-2.5 px-4 py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 active:scale-[0.98] text-white font-medium text-sm transition shadow-lg shadow-indigo-600/20"
          >
            <Plus size={18} />
            <span>New Chat</span>
          </button>
        </div>

        <div className="px-3 py-2.5 mx-3 my-1 rounded-xl border border-indigo-500/20 bg-indigo-500/5 space-y-2.5 text-xs shrink-0">
          <div className="flex items-center justify-between font-medium">
            <span className="flex items-center gap-1.5 text-indigo-400">
              <Volume2 size={15} />
              <span>Auto Voice Reply</span>
            </span>
            <button
              onClick={() => setAutoSpeak(!autoSpeak)}
              className={`w-9 h-5 flex items-center rounded-full p-1 transition ${autoSpeak ? 'bg-indigo-600 justify-end' : 'bg-slate-700 justify-start'}`}
            >
              <div className="w-3.5 h-3.5 rounded-full bg-white shadow-md" />
            </button>
          </div>

          <div className="space-y-1">
            <label className="text-[10px] text-slate-400 block font-medium">Voice Accent</label>
            <select
              value={speechLang}
              onChange={(e) => setSpeechLang(e.target.value)}
              className={`w-full text-xs px-2.5 py-1.5 rounded-lg border outline-none ${
                darkMode ? 'bg-[#0d1117] border-[#30363d] text-slate-200' : 'bg-white border-slate-300 text-slate-800'
              }`}
            >
              <option value="en-IN">English (India)</option>
              <option value="en-US">English (US)</option>
              <option value="hi-IN">Hindi (हिंदी)</option>
            </select>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1">
          <div className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase px-3 py-1">Recent Conversations</div>
          {sessions.map(session => (
            <div
              key={session.id}
              onClick={() => {
                setActiveSessionId(session.id);
                setSidebarOpen(false);
              }}
              className={`group flex items-center justify-between px-3 py-3 rounded-xl text-sm cursor-pointer transition ${
                activeSessionId === session.id 
                  ? (darkMode ? 'bg-[#21262d] text-white font-medium shadow-sm' : 'bg-slate-200 text-slate-900 font-medium')
                  : (darkMode ? 'text-slate-400 hover:bg-[#21262d]/60 hover:text-slate-200' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900')
              }`}
            >
              <div className="flex items-center gap-2.5 truncate">
                <MessageSquare size={16} className="shrink-0 opacity-70" />
                <span className="truncate">{session.title}</span>
              </div>
              <div className="flex items-center gap-1 opacity-90 md:opacity-0 md:group-hover:opacity-100 transition">
                <button 
                  onClick={(e) => deleteSession(session.id, e)}
                  className="p-1.5 rounded-lg hover:bg-red-500/20 hover:text-red-400 text-slate-400"
                  title="Delete chat"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="p-3 border-t border-inherit space-y-2 shrink-0">
          <div className="flex items-center justify-between px-2.5 py-2 rounded-xl bg-[#0d1117] border border-[#30363d]">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-indigo-500 to-cyan-500 flex items-center justify-center text-white font-bold text-xs shrink-0 shadow-sm">
                {currentUser.displayName ? currentUser.displayName.charAt(0).toUpperCase() : currentUser.email?.charAt(0).toUpperCase() || 'U'}
              </div>
              <div className="truncate text-xs">
                <div className="font-semibold truncate text-white">{currentUser.displayName || currentUser.email || 'User'}</div>
                <div className="text-[10px] text-slate-400 truncate">{currentUser.email}</div>
              </div>
            </div>
            <button 
              onClick={handleLogout}
              className="p-2 rounded-lg hover:bg-red-500/20 hover:text-red-400 text-slate-400 transition"
              title="Sign out"
            >
              <LogOut size={16} />
            </button>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-500 px-1">
            <span>MongoDB Atlas Synced</span>
            <button 
              onClick={() => setDarkMode(!darkMode)}
              className="p-2 rounded-xl hover:bg-[#21262d] text-slate-400 active:scale-95 transition"
              title="Toggle Theme"
            >
              {darkMode ? <Sun size={17} /> : <Moon size={17} />}
            </button>
          </div>
        </div>
      </aside>

      <main className="flex-1 flex flex-col h-full min-w-0 relative overflow-hidden">
        
        <header className={`h-14 px-3 md:px-6 border-b flex items-center justify-between shrink-0 z-30 ${darkMode ? 'bg-[#161b22]/90 border-[#30363d] backdrop-blur' : 'bg-white/90 border-slate-200 backdrop-blur'}`}>
          <div className="flex items-center gap-2 md:gap-3 min-w-0">
            <button 
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="p-2 rounded-xl hover:bg-[#21262d] text-slate-300 active:scale-95 transition shrink-0"
            >
              <Menu size={20} />
            </button>
            
            <div className="relative min-w-0">
              <select
                value={selectedModel}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'gemini-4-neon' || val === 'gemini-4-carbon') {
                    setErrorBanner(`Note: ${val} may require a paid billing-enabled API key if hitting rate limits.`);
                  } else {
                    setErrorBanner(null);
                  }
                  setSelectedModel(val);
                }}
                className={`text-xs md:text-sm font-medium px-3 py-1.5 rounded-xl border outline-none cursor-pointer appearance-none pr-8 truncate max-w-[160px] sm:max-w-xs ${
                  darkMode ? 'bg-[#0d1117] border-[#30363d] text-slate-200' : 'bg-slate-100 border-slate-300 text-slate-800'
                }`}
              >
                {models.map(m => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
                {models.length === 0 && <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash Lite</option>}
              </select>
              <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-slate-400">
                <ChevronRight size={14} className="rotate-90" />
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 md:gap-2 shrink-0">
            {speakingMessageId && (
              <button
                onClick={stopSpeaking}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-red-500/20 text-red-300 border border-red-500/30 hover:bg-red-500/30 transition animate-pulse"
                title="Stop AI Voice"
              >
                <Square size={12} />
                <span className="hidden sm:inline">Stop Voice</span>
              </button>
            )}

            {activeSession?.messages.length > 0 && (
              <>
                <button
                  onClick={exportChatAsMarkdown}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
                    darkMode ? 'border-[#30363d] hover:bg-[#21262d] text-slate-300' : 'border-slate-300 hover:bg-slate-100 text-slate-700'
                  }`}
                  title="Export Chat"
                >
                  <Download size={14} />
                  <span className="hidden sm:inline">Export</span>
                </button>
                <button
                  onClick={clearCurrentChat}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
                    darkMode ? 'border-[#30363d] hover:bg-[#21262d] text-slate-300' : 'border-slate-300 hover:bg-slate-100 text-slate-700'
                  }`}
                  title="Clear Chat"
                >
                  <RefreshCw size={14} />
                  <span className="hidden sm:inline">Clear</span>
                </button>
              </>
            )}
          </div>
        </header>

        {isListening && (
          <div className="bg-red-600 text-white px-4 py-2.5 flex items-center justify-between text-xs font-medium shrink-0 animate-pulse shadow-lg z-20">
            <div className="flex items-center gap-2.5 mx-auto">
              <span className="w-3 h-3 rounded-full bg-white animate-ping" />
              <span>Listening ({speechLang})... Speak now!</span>
            </div>
            <button 
              onClick={() => {
                if (recognitionRef.current) recognitionRef.current.stop();
              }}
              className="bg-red-700 px-3 py-1 rounded-lg hover:bg-red-800 transition text-xs font-semibold"
            >
              Done
            </button>
          </div>
        )}

        {errorBanner && (
          <div className="bg-amber-500/10 border-b border-amber-500/20 px-4 py-3 flex items-center justify-between text-amber-300 text-xs shrink-0 z-20">
            <div className="flex items-center gap-2">
              <AlertCircle size={16} className="shrink-0 text-amber-400" />
              <span className="break-words">{errorBanner}</span>
            </div>
            <button onClick={() => setErrorBanner(null)} className="hover:text-amber-200 p-1"><X size={14} /></button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-3 sm:px-6 md:px-8 py-6 space-y-6">
          {!activeSession || activeSession.messages.length === 0 ? (
            <div className="max-w-xl mx-auto my-auto py-12 text-center space-y-6 px-2">
              <div className="w-16 h-16 md:w-20 md:h-20 mx-auto rounded-3xl bg-gradient-to-tr from-indigo-500 to-cyan-500 flex items-center justify-center text-white shadow-2xl shadow-indigo-500/30 text-3xl md:text-4xl font-black">
                M
              </div>
              <div className="space-y-2">
                <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-white">How can MOBIX help you today?</h2>
                <p className={`text-sm md:text-base ${darkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                  Instant AI answers in Hindi, English, and Hinglish. Synced with MongoDB Atlas.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 text-left">
                {[
                  { title: 'Write a React component', prompt: 'Write a responsive React component with Tailwind CSS for a modern pricing table.' },
                  { title: 'Explain Quantum Computing', prompt: 'Explain quantum computing in simple Hindi and English (Hinglish).' },
                  { title: 'Plan a 3-day Goa trip', prompt: 'Create an exciting 3-day travel itinerary for Goa with top beaches and food spots.' },
                  { title: 'Draft a professional email', prompt: 'Draft a polite follow-up email to a client after a project milestone meeting.' }
                ].map((item, idx) => (
                  <button
                    key={idx}
                    onClick={() => handleSendMessage(item.prompt)}
                    className={`p-3.5 md:p-4 rounded-2xl border text-left transition active:scale-[0.98] group ${
                      darkMode 
                        ? 'bg-[#161b22] border-[#30363d] hover:border-indigo-500/50 hover:bg-[#21262d]' 
                        : 'bg-white border-slate-200 hover:border-indigo-400 hover:bg-slate-50 shadow-sm'
                    }`}
                  >
                    <div className="font-semibold text-sm group-hover:text-indigo-400 transition text-white">{item.title}</div>
                    <div className={`text-xs mt-1 line-clamp-1 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>{item.prompt}</div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="max-w-3xl mx-auto space-y-6">
              {activeSession.messages.map((msg) => (
                <div 
                  key={msg.id} 
                  className={`flex gap-3 md:gap-4 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  {msg.role === 'assistant' && (
                    <div className="w-8 h-8 md:w-9 md:h-9 rounded-xl bg-gradient-to-tr from-indigo-500 to-cyan-500 flex items-center justify-center text-white font-bold text-xs shrink-0 shadow-md">
                      M
                    </div>
                  )}

                  <div className={`group relative max-w-[88%] sm:max-w-[82%] md:max-w-[80%] rounded-2xl px-4 py-3 md:px-5 md:py-3.5 text-sm leading-relaxed overflow-hidden break-words ${
                    msg.role === 'user' 
                      ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white rounded-br-sm shadow-md shadow-indigo-600/20' 
                      : (darkMode ? 'bg-[#161b22] border border-[#30363d] text-slate-100 rounded-bl-sm shadow-sm' : 'bg-white border border-slate-200 text-slate-900 rounded-bl-sm shadow-sm')
                  }`}>
                    {msg.role === 'assistant' ? (
                      <div 
                        className="prose prose-invert max-w-none text-sm [&>pre]:bg-[#0d1117] [&>pre]:p-3 [&>pre]:rounded-lg [&>pre]:overflow-x-auto [&>code]:text-cyan-300"
                        dangerouslySetInnerHTML={renderMarkdown(msg.content)}
                      />
                    ) : (
                      <div className="whitespace-pre-wrap">{msg.content}</div>
                    )}

                    <div className={`flex flex-wrap items-center gap-2 md:gap-3 mt-2.5 pt-2 border-t opacity-90 md:opacity-0 md:group-hover:opacity-100 transition text-xs ${
                      msg.role === 'user' ? 'border-indigo-500/30 text-indigo-200' : 'border-[#30363d] text-slate-400'
                    }`}>
                      <button 
                        onClick={() => copyToClipboard(msg.content, msg.id)}
                        className="flex items-center gap-1 hover:text-indigo-400 transition py-1"
                        title="Copy text"
                      >
                        {copiedId === msg.id ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                        <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                      </button>

                      {msg.role === 'assistant' && (
                        <div className="flex items-center gap-2 ml-auto">
                          <button 
                            onClick={() => speakMessage(msg.content, msg.id)}
                            className={`flex items-center gap-1 hover:text-indigo-400 transition font-medium py-1 ${
                              speakingMessageId === msg.id ? 'text-indigo-400' : ''
                            }`}
                            title="Play / Pause / Resume Voice"
                          >
                            {speakingMessageId === msg.id ? (
                              isPausedSpeech ? <Play size={13} className="text-emerald-400" /> : <Pause size={13} className="text-indigo-400" />
                            ) : (
                              <Volume2 size={13} />
                            )}
                            <span>
                              {speakingMessageId === msg.id ? (isPausedSpeech ? 'Resume' : 'Pause') : 'Listen'}
                            </span>
                          </button>

                          {speakingMessageId === msg.id && (
                            <button 
                              onClick={stopSpeaking}
                              className="text-red-400 hover:text-red-300 flex items-center gap-0.5 py-1"
                              title="Stop speaking"
                            >
                              <Square size={11} />
                              <span>Stop</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {msg.role === 'user' && (
                    <div className="w-8 h-8 md:w-9 md:h-9 rounded-xl bg-[#21262d] flex items-center justify-center text-white font-bold text-xs shrink-0 shadow-md border border-[#30363d]">
                      U
                    </div>
                  )}
                </div>
              ))}

              {isLoading && (
                <div className="flex gap-3 md:gap-4 items-center">
                  <div className="w-8 h-8 md:w-9 md:h-9 rounded-xl bg-gradient-to-tr from-indigo-500 to-cyan-500 flex items-center justify-center text-white font-bold text-xs shrink-0 animate-pulse shadow-md">
                    M
                  </div>
                  <div className={`px-4 py-3 rounded-2xl rounded-bl-sm border text-sm flex items-center gap-2.5 ${
                    darkMode ? 'bg-[#161b22] border-[#30363d] text-slate-400' : 'bg-white border-slate-200 text-slate-600'
                  }`}>
                    <div className="w-2.5 h-2.5 rounded-full bg-indigo-500 animate-ping" />
                    <span className="font-medium">Typing...</span>
                  </div>
                </div>
              )}
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Bottom Composer */}
        <div className={`p-3 md:p-4 border-t shrink-0 z-20 ${darkMode ? 'bg-[#0d1117] border-[#30363d]' : 'bg-white border-slate-200'}`}>
          <div className="max-w-3xl mx-auto space-y-2">
            
            <div className={`relative flex items-end rounded-2xl border transition shadow-sm ${
              darkMode ? 'bg-[#161b22] border-[#30363d] focus-within:border-indigo-500' : 'bg-slate-50 border-slate-300 focus-within:border-indigo-500'
            }`}>
              
              <textarea
                ref={inputRef}
                value={inputMessage}
                onChange={(e) => setInputMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendMessage();
                  }
                }}
                placeholder="Type your message or tap mic..."
                rows={1}
                className="flex-1 bg-transparent border-0 outline-none resize-none px-3.5 py-3 md:px-4 md:py-3.5 max-h-32 text-sm placeholder:text-slate-500 text-white"
              />

              <div className="flex items-center gap-1.5 p-1.5 md:p-2 shrink-0">
                <button
                  type="button"
                  onClick={toggleListening}
                  className={`p-2.5 md:px-3.5 md:py-2.5 rounded-xl transition flex items-center gap-1.5 font-medium text-xs ${
                    isListening 
                      ? 'bg-red-500 text-white animate-pulse shadow-lg shadow-red-500/30' 
                      : (darkMode ? 'text-slate-200 hover:bg-[#21262d] bg-[#21262d]/80 border border-[#30363d]' : 'text-slate-800 hover:bg-slate-200 bg-slate-100 border border-slate-300')
                  }`}
                  title={isListening ? 'Listening... click to stop' : 'Tap to speak'}
                >
                  {isListening ? <MicOff size={17} /> : <Mic size={17} />}
                  <span className="hidden sm:inline">{isListening ? 'Listening' : 'Voice'}</span>
                </button>

                <button
                  type="button"
                  disabled={!inputMessage.trim() || isLoading}
                  onClick={() => handleSendMessage()}
                  className={`p-2.5 md:px-4 md:py-2.5 rounded-xl transition font-semibold shadow-md flex items-center justify-center ${
                    inputMessage.trim() && !isLoading
                      ? 'bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white shadow-indigo-600/30 cursor-pointer active:scale-95'
                      : (darkMode ? 'bg-[#21262d] text-slate-500 cursor-not-allowed' : 'bg-slate-200 text-slate-400 cursor-not-allowed')
                  }`}
                  title="Send message"
                >
                  <Send size={17} />
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-500 px-1">
              <span className="truncate">
                {speechLang} • Auto-speak: {autoSpeak ? 'On' : 'Off'}
              </span>
              {activeSession?.messages.length > 0 && !isLoading && (
                <button 
                  onClick={regenerateLastResponse}
                  className="hover:text-indigo-400 transition flex items-center gap-1 shrink-0"
                >
                  <RotateCcw size={12} />
                  <span>Regenerate</span>
                </button>
              )}
            </div>

          </div>
        </div>

      </main>
    </div>
  );
}
