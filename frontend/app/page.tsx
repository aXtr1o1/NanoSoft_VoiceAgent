"use client";

import React, { useState, useEffect, useRef } from "react";
import AgentHistory from "./components/Histroy";

function formatDuration(seconds: number) {
  const m = Math.floor(seconds / 60).toString().padStart(2, "0");
  const s = (seconds % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

export default function Dashboard() {
  const [language, setLanguage] = useState("English");
  const [greetingMode, setGreetingMode] = useState("Standard Greeting Message");
  const [greetingMessage, setGreetingMessage] = useState(
    "Hello this is Agent, How can I assist you today?"
  );
  const [rulesAndTone, setRulesAndTone] = useState(
    "You are Agent, the virtual NanoSoft assistant. Maintain a warm, respectful, concise, and natural tone with human-like fillers."
  );
    const handleSelectLLM = (name: string) => {
      console.log("Selected LLM", name);
    };

    const handleEnableExpressive = () => {
      console.log("Expressive Mode enabled");
    };

    const handleDismissExpressive = () => {
      console.log("Expressive Mode dismissed");
    };

    const handleSelectVoice = (voice: string) => {
      console.log("Selected voice", voice);
    };

    // LLM modal state
    const [isLLMModalOpen, setIsLLMModalOpen] = useState(false);
    const [backupMode, setBackupMode] = useState<"Models"|"Custom"|"Disabled">("Models");
    const [selectedLLM, setSelectedLLM] = useState("Gemini 2.5 Flash");
    const [temperature, setTemperature] = useState(0.2);
    const [thinkingBudget, setThinkingBudget] = useState(false);
    const [tokenLimit, setTokenLimit] = useState(-1);
    const [modelSearch, setModelSearch] = useState('');
    const [customModels, setCustomModels] = useState<Array<{id:string,name:string,desc?:string,latency?:string,price?:string}>>([]);
    const [newModelName, setNewModelName] = useState('');
    const [showModelList, setShowModelList] = useState(false);
    const searchRef = useRef<HTMLInputElement | null>(null);
    // Voice modal state
    const [isVoiceModalOpen, setIsVoiceModalOpen] = useState(false);
    const [selectedVoice, setSelectedVoice] = useState('Eric - Smooth, Trustworthy');
    const [voiceTTSFamily, setVoiceTTSFamily] = useState('Flash');
    const [stability, setStability] = useState(0.5);
    const [speed, setSpeed] = useState(0.5);
    const [similarity, setSimilarity] = useState(0.8);

    // Theme (light/dark)
    const [theme, setTheme] = useState<'light'|'dark'>('light');
    const [profileMenuOpen, setProfileMenuOpen] = useState(false);

    // Central theme applier: updates localStorage, DOM classes and state immediately
    const applyTheme = (t: 'light'|'dark') => {
      if (typeof window === 'undefined') return;
      try {
        localStorage.setItem('ns_theme', t);
        // add class on html and body for broad selector coverage
        document.documentElement.classList.remove('theme-light', 'theme-dark');
        document.documentElement.classList.add(t === 'dark' ? 'theme-dark' : 'theme-light');
        document.body.classList.remove('theme-light', 'theme-dark');
        document.body.classList.add(t === 'dark' ? 'theme-dark' : 'theme-light');
        setTheme(t);
        console.log('applyTheme -> applied', t);
      } catch (e) {
        console.warn('applyTheme failed', e);
      }
    };

    // Initialize theme on mount
    useEffect(() => {
      if (typeof window === 'undefined') return;
      const t = localStorage.getItem('ns_theme');
      if (t === 'dark' || t === 'light') applyTheme(t as 'light'|'dark');
      else applyTheme('light');
    }, []);

    useEffect(()=>{
      if (isLLMModalOpen && showModelList && searchRef.current) {
        searchRef.current.focus();
      }
    },[isLLMModalOpen, showModelList]);

    const modelGroups = [
      { group: 'Anthropic', models: [{ id: 'claude-sonnet-4.6', name: 'Claude Sonnet 4.6', desc: 'High-quality assistant', latency: '~74 ~997ms', price: '$0.0225/min' }, { id:'claude-4.5', name:'Claude Sonnet 4.5', desc:'General purpose', latency:'~73 ~1.46s', price:'$0.0225/min' }] },
      { group: 'Google', models: [{ id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', desc: 'Low-latency', latency: '~72 ~999ms', price: '$0.0011/min' }, { id:'gemini-3-pro', name:'Gemini 3 Pro', desc:'Preview', latency:'~69 ~3.4s', price:'$0.0156/min' }] },
      { group: 'OpenAI', models: [{ id: 'gpt-4o-mini', name: 'GPT-4o-mini', desc: 'Compact OpenAI model', latency:'~58 ~789ms', price:'$0.0011/min' }, { id:'gpt-3-5', name:'GPT-3.5 Turbo', desc:'Balanced', latency:'~52 ~3ms', price:'$0.0034/min' }] },
    ];

    const staticVoices = [
      { id: 'eric', name: 'Eric - Smooth, Trustworthy', meta: 'Primary' },
      { id: 'maya', name: 'Maya - Warm, Friendly', meta: 'Secondary' },
      { id: 'liam', name: 'Liam - Clear, Professional', meta: 'Secondary' },
      { id: 'sophia', name: 'Sophia - Energetic, Bright', meta: 'Secondary' },
    ];

    const [view, setView] = useState<'dashboard'|'config'|'history'>('dashboard');

  return (
    <>
    <main className={`NanoSoft-root ${isLLMModalOpen ? 'modal-open' : ''} ${theme==='dark'?'theme-dark':'theme-light'}`}>
      <aside className="NanoSoft-sidebar" style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
        <div className="sidebar-top" style={{position:'relative'}}>
            <div style={{position:'absolute',top:8,right:8}}>
            <button
              onClick={() => { console.log('theme toggle clicked - current:', theme); applyTheme(theme === 'dark' ? 'light' : 'dark'); }}
              aria-label="Toggle theme"
              title="Toggle theme"
              className="theme-toggle"
            >
              {theme === 'dark' ? (
                // Moon icon
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={{color: 'currentColor'}}>
                  <path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" fill="currentColor" />
                </svg>
              ) : (
                // Sun icon
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style={{color:'currentColor'}}>
                  <path d="M12 4v2M12 18v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41M12 8a4 4 0 100 8 4 4 0 000-8z" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </button>
          </div>
          <div className="logo">◈</div>
          <div className="brand">NanoSoft VoiceAgent</div>
          <div className="subtitle">Automate customer conversations with AI</div>
        </div>

        <nav className="sidebar-nav">
          <button className={`nav-item ${view==='dashboard'?'active':''}`} onClick={() => setView('dashboard')}>Dashboard</button>
          <button className={`nav-item ${view==='config'?'active':''}`} onClick={() => setView('config')}>Agent</button>
          <button className={`nav-item ${view==='history'?'active':''}`} onClick={() => setView('history')}>History</button>
        
        </nav>

        {/* Profile container placed at the bottom of the sidebar (labels removed) */}
        <div style={{ marginTop: 'auto', position: 'relative' }}>
          <div
            className="sidebar-profile"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: '12px 14px',
              borderTop: '0.5px solid #ecebea',
              position: 'sticky',
              bottom: 12,
              background: 'transparent',
            }}
          >
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: '50%',
                background: '#111827',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                flexShrink: 0,
              }}
            >
              N
            </div>

            {/* static labels removed; menu lives in dropup */}

            <div style={{ width: 8 }} />

            <button
              aria-label="Open profile"
              title="Open profile"
              className="settings"
              onClick={() => setProfileMenuOpen((s) => !s)}
              style={{
                border: 'none',
                background: 'transparent',
                cursor: 'pointer',
                color: '#6b7280',
                padding: 6,
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <svg width="18" height="14" viewBox="0 0 18 14" fill="none" xmlns="http://www.w3.org/2000/svg" style={{color: 'currentColor'}}>
                <rect x="0" y="1" width="18" height="2" rx="1" fill="currentColor" />
                <rect x="0" y="6" width="18" height="2" rx="1" fill="currentColor" />
                <rect x="0" y="11" width="18" height="2" rx="1" fill="currentColor" />
              </svg>
            </button>
          </div>

          {profileMenuOpen && (
            <>
              <div onClick={() => setProfileMenuOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 90 }} />
              <div style={{ position: 'absolute', right: 12, bottom: 62, zIndex: 100 }}>
                <div style={{ minWidth: 180, background: '#ffffff', border: '0.5px solid #dedad2', borderRadius: 8, boxShadow: '0 6px 20px rgba(0,0,0,0.12)', overflow: 'hidden', fontFamily: 'system-ui, -apple-system, sans-serif' }}>
                  <button onClick={() => { setProfileMenuOpen(false); }} style={{ display: 'block', width: '100%', padding: '10px 12px', textAlign: 'left', border: 'none', background: 'transparent', cursor: 'pointer' }}>profile</button>
                  <button onClick={() => { setProfileMenuOpen(false); }} style={{ display: 'block', width: '100%', padding: '10px 12px', textAlign: 'left', border: 'none', background: 'transparent', cursor: 'pointer' }}>settings</button>
                  <button onClick={() => { setProfileMenuOpen(false); }} style={{ display: 'block', width: '100%', padding: '10px 12px', textAlign: 'left', border: 'none', background: 'transparent', cursor: 'pointer' }}>Manage Account</button>
                  <button onClick={() => { setProfileMenuOpen(false); }} style={{ display: 'block', width: '100%', padding: '10px 12px', textAlign: 'left', border: 'none', background: 'transparent', cursor: 'pointer' }}>Upgrade Plan</button>
                </div>
              </div>
            </>
          )}
        </div>
      </aside>

      <section className="NanoSoft-main">
        <header className="main-header">
          <div className="agent-name">Agent</div>
          <div className="header-right">
           <button className="call-Agent">Call Agent</button>
          </div>
        </header>

        {view === 'config' ? (
        <div className="content-grid">
          <div className="panel">
            <h3>Model & Behaviour</h3>
            <div className="form-row">
                  {/* Custom models group */}
                  {customModels.length > 0 && (
                    <div style={{marginBottom:16}}>
                      <div style={{fontSize:13,fontWeight:700,marginBottom:8,color:'#111827'}}>Custom</div>
                      <div style={{display:'flex',flexDirection:'column',gap:8}}>
                        {customModels.filter(m => m.name.toLowerCase().includes(modelSearch.toLowerCase())).map(m => (
                          <div key={m.id} style={{display:'flex',justifyContent:'space-between',alignItems:'center',padding:'10px',borderRadius:8,border:'1px solid #eef2f5'}}>
                            <div>
                              <div style={{fontWeight:600}}>{m.name}</div>
                              <div style={{fontSize:12,color:'#6b7280'}}>{m.desc || 'Custom model'}</div>
                            </div>
                            <div style={{display:'flex',alignItems:'center',gap:12}}>
                              <button onClick={() => { setSelectedLLM(m.name); handleSelectLLM(m.name); setIsLLMModalOpen(false); }} className="contact-sales">Choose</button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
              <label>Language</label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
              >
                <option>English</option>
                <option>Spanish</option>
                <option>French</option>
                <option>German</option>
                <option>Hindi</option>
                <option>Tamil</option>
              </select>
            </div>

            <div className="form-row">
              <label>Greeting Mode</label>
              <select
                value={greetingMode}
                onChange={(e) => setGreetingMode(e.target.value)}
              >
                <option>Standard Greeting Message</option>
                <option>Custom Message</option>
                <option>Contextual Greeting</option>
              </select>
            </div>

            <div className="form-row">
              <label>Greeting Message</label>
              <textarea
                value={greetingMessage}
                onChange={(e) => setGreetingMessage(e.target.value)}
              />
              <div className="char-count">{greetingMessage.length}/255 characters</div>
            </div>
          </div>

          <div className="panel large">
            <h3>System Prompt</h3>
            <div className="behaviour-box">
              <p>
                <strong>Rules and Tone</strong>
              </p>
              <textarea
                className="behaviour-textarea"
                value={rulesAndTone}
                onChange={(e) => setRulesAndTone(e.target.value)}
              />
              <div className="char-count">{rulesAndTone.length}/2000 characters</div>
            </div>
          </div>
          {/* LLM Selection Panel */}
          <div className="panel">
            <h3>LLM</h3>
            <div className="form-row">
              <label>Model</label>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <div style={{ fontWeight: 600 }}>{selectedLLM}</div>
                  <div style={{ fontSize: 12, color: '#6b7280' }}>Primary</div>
                </div>
                <div>
                  <button className="contact-sales" onClick={() => { setModelSearch(''); setShowModelList(true); setIsLLMModalOpen(true); }}>Change</button>
                </div>
              </div>
            </div>
          </div>
                {/* Homepage: LLM inline settings removed (kept in modal only) */}

          {/* Voices / Expressive Mode Panel */}
          <div className="panel">
            <h3>Voices</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <div style={{ fontWeight: 600 }}>Eric - Smooth, Trustworthy</div>
                  <div style={{ fontSize: 12, color: "#6b7280" }}>Primary</div>
                </div>
                <div>
                  <button className="contact-sales" onClick={() => { setSelectedVoice('Eric - Smooth, Trustworthy'); setIsVoiceModalOpen(true); }}>Select</button>
                </div>
              </div>

              <div className="panel" style={{ border: "1px solid #eef2f5", padding: 12, borderRadius: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={{ fontWeight: 600 }}>Expressive Mode <span style={{ fontSize: 12, marginLeft: 8 }}>New</span></div>
                </div>
                <p style={{ marginTop: 8 }}>Enhance your agent with emotionally intelligent speech, natural intonation, and expressive audio tags.</p>
                {/* Enable/Dismiss buttons removed per request */}
              </div>
            </div>
          </div>
        </div>
        ) : view === 'history' ? (
          <div className="w-full">
            <AgentHistory />
          </div>
        ) : (
          <div className="w-full">
              <div className="px-6 py-4">
              <h2 style={{fontSize:24,fontWeight:700}}>Good afternoon</h2>
              <p style={{marginTop:6}}>Summary dashboard — Active calls, charts and metrics will appear here.</p>
            </div>

            <div className="w-full px-6 mt-4">
              <div className="bg-white/5 border rounded-md p-4" style={{ borderColor: 'rgba(255,255,255,0.04)' }}>
                <h3 className="font-display text-sm mb-2">Active Agents</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr style={{ textAlign: 'left' }}>
                        <th className="py-2">Agent</th>
                        <th className="py-2">Calls</th>
                        <th className="py-2">Total Duration</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[
                        { name: 'Alex Johnson', calls: 24, duration: 4520 },
                        { name: 'Priya Sharma', calls: 18, duration: 3780 },
                        { name: 'Miguel Torres', calls: 12, duration: 2410 },
                        { name: 'Liu Wei', calls: 9, duration: 1825 },
                        { name: 'Sara Müller', calls: 6, duration: 940 },
                      ].map((a) => (
                        <tr key={a.name}>
                          <td className="py-2">{a.name}</td>
                          <td className="py-2">{a.calls}</td>
                          <td className="py-2">{formatDuration(a.duration)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>
      </main>

      {/* LLM Configuration Modal (rendered outside of main so blur doesn't affect it) */}
      {isLLMModalOpen && (
        <div style={{position:'fixed',inset:0,display:'flex',alignItems:'center',justifyContent:'center',background:'rgba(0,0,0,0.4)',zIndex:60}}>
          <div className="panel" style={{width:720,borderRadius:10,padding:20}}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:8}}>
              <h3 style={{margin:0}}>LLM</h3>
              <button onClick={() => setIsLLMModalOpen(false)} style={{border:'none',background:'transparent',fontSize:18}}>✕</button>
            </div>

            {/* Backup mode tabs (only Default shown) */}
              <div style={{display:'flex',gap:8,marginBottom:12}}>
                {(['Models'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => { setBackupMode(m); setShowModelList(false); setModelSearch(''); }}
                  style={{padding:'8px 12px',borderRadius:8,border: backupMode===m? '1px solid rgba(255,255,255,0.12)':'1px solid rgba(255,255,255,0.06)',background: backupMode===m? 'rgba(255,255,255,0.02)':'transparent'}}
                >
                  {m}
                </button>
              ))}
            </div>

            {showModelList ? (
              <div style={{display:'flex',flexDirection:'column',gap:12}}>
                <input ref={searchRef} aria-label="Search LLM" value={modelSearch} onChange={(e)=>setModelSearch(e.target.value)} placeholder="Search LLM" style={{width:'100%',padding:10,borderRadius:8,border:'1px solid #e6eef9'}} />
                <div style={{overflowY:'auto',maxHeight:340,paddingRight:8}}>
                  {modelGroups.map(g=>{
                    const filtered = g.models.filter(m => m.name.toLowerCase().includes(modelSearch.toLowerCase()) || (m.desc||'').toLowerCase().includes(modelSearch.toLowerCase()));
                    if (!filtered.length) return null;
                    return (
                      <div key={g.group} style={{marginBottom:12}}>
                        <div style={{fontSize:13,fontWeight:700,marginBottom:8}}>{g.group}</div>
                        <div style={{display:'flex',flexDirection:'column',gap:8}}>
                          {filtered.map(m=> (
                            <div key={m.id} style={{display:'flex',justifyContent:'space-between',alignItems:'center',padding:10,borderRadius:8,border:'1px solid #eef2f5'}}>
                              <div>
                                <div style={{fontWeight:600}}>{m.name}</div>
                                <div style={{fontSize:12,color:'#6b7280'}}>{m.desc}</div>
                              </div>
                              <div style={{display:'flex',alignItems:'center',gap:8}}>
                                <div style={{textAlign:'right',fontSize:12,color:'#9ca3af'}}>
                                  <div>{m.latency}</div>
                                  <div>{m.price}</div>
                                </div>
                                <button className="contact-sales" onClick={() => { setSelectedLLM(m.name); handleSelectLLM(m.name); setShowModelList(false); }}>Choose</button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}

                  {customModels.length > 0 && (
                    <div style={{marginTop:8}}>
                      <div style={{fontSize:13,fontWeight:700,marginBottom:8}}>Custom</div>
                      <div style={{display:'flex',flexDirection:'column',gap:8}}>
                        {customModels.filter(m=>m.name.toLowerCase().includes(modelSearch.toLowerCase())).map(m=> (
                          <div key={m.id} style={{display:'flex',justifyContent:'space-between',alignItems:'center',padding:10,borderRadius:8,border:'1px solid #eef2f5'}}>
                            <div>
                              <div style={{fontWeight:600}}>{m.name}</div>
                              <div style={{fontSize:12,color:'#6b7280'}}>{m.desc || 'Custom model'}</div>
                            </div>
                            <button className="contact-sales" onClick={() => { setSelectedLLM(m.name); handleSelectLLM(m.name); setShowModelList(false); }}>Choose</button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div style={{display:'flex',gap:8,alignItems:'center'}}>
                  <input value={newModelName} onChange={(e)=>setNewModelName(e.target.value)} placeholder="Add custom model name" style={{flex:1,padding:8,borderRadius:8,border:'1px solid #e6eef9'}} />
                  <button className="contact-sales" onClick={() => {
                    const name = newModelName.trim(); if (!name) return; const id = `custom-${Date.now()}`;
                    setCustomModels(prev=>[{id,name,desc:'User added',latency:'-',price:'-'},...prev]); setNewModelName('');
                  }}>Add</button>
                </div>
              </div>
            ) : (
              <div style={{borderTop:'1px solid #eef2f5',paddingTop:12}}>
                <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:8}}>
                  <div>
                    <div style={{fontWeight:600}}>{selectedLLM} <span style={{fontSize:12,color:'#6b7280',marginLeft:8}}>Primary</span></div>
                    <div style={{fontSize:12,color:'#6b7280'}}>Configure how backup LLMs are used when the primary LLM fails.</div>
                  </div>
                  <div>
                    <button className="contact-sales" onClick={() => { setShowModelList(true); setModelSearch(''); }}>Change</button>
                  </div>
                </div>

                <div style={{marginTop:12}}>
                  <label style={{display:'block',marginBottom:6,color:'#6b7280'}}>Temperature</label>
                  <input type="range" min={0} max={1} step={0.01} value={temperature} onChange={(e)=>setTemperature(parseFloat(e.target.value))} style={{width:'100%'}} />
                  <div style={{display:'flex',justifyContent:'space-between',fontSize:12,color:'#9ca3af'}}><span>More deterministic</span><span>More expressive</span></div>
                </div>

                <div style={{display:'flex',alignItems:'center',gap:12,marginTop:12}}>
                  <label style={{fontSize:13}}>Thinking Budget</label>
                  <input type="checkbox" checked={thinkingBudget} onChange={(e)=>setThinkingBudget(e.target.checked)} />
                  <div style={{fontSize:12,color:'#6b7280'}}>Control internal reasoning tokens</div>
                </div>

                <div style={{marginTop:12}}>
                  <label style={{display:'block',fontSize:13,color:'#6b7280'}}>Limit token usage</label>
                  <input type="number" value={tokenLimit} onChange={(e)=>setTokenLimit(Number(e.target.value))} style={{width:120,padding:8,borderRadius:6,border:'1px solid #e6eef9'}} />
                  <div style={{fontSize:12,color:'#9ca3af',marginTop:6}}>The maximum number of tokens the LLM can predict. -1 means no limit.</div>
                </div>

                <div style={{display:'flex',justifyContent:'flex-end',gap:8,marginTop:16}}>
                  <button className="settings" onClick={()=>setIsLLMModalOpen(false)}>Cancel</button>
                  <button className="contact-sales" onClick={()=>{ setIsLLMModalOpen(false); console.log('LLM settings saved'); }}>Save</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {/* Voice Configuration Modal */}
      {isVoiceModalOpen && (
        <div style={{position:'fixed',inset:0,display:'flex',alignItems:'center',justifyContent:'center',background:'rgba(0,0,0,0.35)',zIndex:70}}>
          <div className="panel" style={{width:520,borderRadius:10,padding:18}}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:8}}>
              <h4 style={{margin:0}}>{selectedVoice}</h4>
              <button onClick={() => setIsVoiceModalOpen(false)} style={{border:'none',background:'transparent',fontSize:18}}>✕</button>
            </div>

            <div style={{marginTop:8}}>
              <div style={{fontSize:13,fontWeight:700,marginBottom:8}}>Voice</div>
              <div style={{marginBottom:12}}>
                <select value={selectedVoice} onChange={(e)=>setSelectedVoice(e.target.value)} style={{width:'100%',padding:12,borderRadius:8,border:'1px solid #eef2f5'}}>
                  {staticVoices.map(v => (
                    <option key={v.id} value={v.name}>{v.name} {v.meta?` - ${v.meta}`:''}</option>
                  ))}
                </select>
              </div>

              <label style={{display:'block',fontSize:13,color:'#6b7280',marginBottom:6}}>TTS model family</label>
              <select value={voiceTTSFamily} onChange={(e)=>setVoiceTTSFamily(e.target.value)} style={{width:'100%',padding:8,borderRadius:8,border:'1px solid #e6eef9',marginBottom:12}}>
                <option>Flash</option>
                <option>Standard</option>
                <option>Neural</option>
              </select>

              <div style={{marginTop:8}}>
                <label style={{display:'block',marginBottom:6,color:'#6b7280'}}>Stability</label>
                <input type="range" min={0} max={1} step={0.01} value={stability} onChange={(e)=>setStability(parseFloat(e.target.value))} style={{width:'100%'}} />
                <div style={{display:'flex',justifyContent:'space-between',fontSize:12,color:'#9ca3af'}}><span>More expressive</span><span>More consistent</span></div>
              </div>

              <div style={{marginTop:12}}>
                <label style={{display:'block',marginBottom:6,color:'#6b7280'}}>Speed</label>
                <input type="range" min={0} max={1} step={0.01} value={speed} onChange={(e)=>setSpeed(parseFloat(e.target.value))} style={{width:'100%'}} />
                <div style={{display:'flex',justifyContent:'space-between',fontSize:12,color:'#9ca3af'}}><span>Slower</span><span>Faster</span></div>
              </div>

              <div style={{marginTop:12}}>
                <label style={{display:'block',marginBottom:6,color:'#6b7280'}}>Similarity</label>
                <input type="range" min={0} max={1} step={0.01} value={similarity} onChange={(e)=>setSimilarity(parseFloat(e.target.value))} style={{width:'100%'}} />
                <div style={{display:'flex',justifyContent:'space-between',fontSize:12,color:'#9ca3af'}}><span>Low</span><span>High</span></div>
              </div>

              <div style={{display:'flex',justifyContent:'flex-end',gap:8,marginTop:16}}>
                <button className="settings" onClick={()=>setIsVoiceModalOpen(false)}>Cancel</button>
                <button className="contact-sales" onClick={() => { setIsVoiceModalOpen(false); console.log('Voice settings saved', {selectedVoice, voiceTTSFamily, stability, speed, similarity}); }}>Save</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}