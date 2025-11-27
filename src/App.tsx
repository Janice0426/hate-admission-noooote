import React, { useState, useEffect, useRef } from 'react';
import { Clipboard, Activity, AlertCircle, Stethoscope, Eraser, FileText, Send, Loader2, Key, Lock, Brain, Plus, ChevronDown, Settings, X, Save, Trash2, FilePlus, Cloud, LogIn, LogOut, Globe, Share2, DownloadCloud, Users } from 'lucide-react';

// --- FIREBASE IMPORTS ---
import { initializeApp } from "firebase/app";
import { getAuth, signInWithPopup, GoogleAuthProvider, signOut, onAuthStateChanged, User as FirebaseUser } from "firebase/auth";
import { getFirestore, doc, setDoc, getDoc, collection, addDoc, deleteDoc, onSnapshot, query } from "firebase/firestore";

// ★★★★★★★★★★★★★★★★★★★★★★★★★★★★★
// 請在下方「大括號裡面」貼上您的 Config
// ⚠️ 注意：只要貼 apiKey: "...", authDomain: "..." 這些內容就好
// ⚠️ 不要把 "const firebaseConfig =" 這幾個字也貼進去
// ★★★★★★★★★★★★★★★★★★★★★★★★★★★★★

const firebaseConfig = {
  apiKey: "AIzaSyDbuMY4utvAx2Q1GTIED0Z6Y9WMArWDBh4",
  authDomain: "hate-admission-nooote.firebaseapp.com",
  projectId: "hate-admission-nooote",
  storageBucket: "hate-admission-nooote.firebasestorage.app",
  messagingSenderId: "294474697668",
  appId: "1:294474697668:web:4eb3250621b24b521d3291"
};

// --- 錯誤捕捉元件 (Error Boundary) ---
class ErrorBoundary extends React.Component<{children: React.ReactNode}, {hasError: boolean, error: any}> {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="p-8 bg-red-50 text-red-900 h-screen flex flex-col items-center justify-center text-center">
          <AlertCircle className="w-16 h-16 mb-4 text-red-500" />
          <h1 className="text-2xl font-bold mb-2">程式發生錯誤 (Error)</h1>
          <p className="mb-4">請截圖傳給工程師，或檢查您的 Firebase Config 格式。</p>
          <pre className="bg-white p-4 rounded border border-red-200 text-left overflow-auto max-w-lg text-xs font-mono">
            {this.state.error?.toString()}
          </pre>
        </div>
      );
    }
    return this.props.children;
  }
}

// Initialize Firebase
let app, auth, db, googleProvider;
if (firebaseConfig.apiKey) {
  try {
    app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getFirestore(app);
    googleProvider = new GoogleAuthProvider();
  } catch (e) {
    console.error("Firebase init failed:", e);
  }
}

const APP_ID = 'ai-admission-note'; 

// Type Definitions
interface ExampleTemplate {
  id: string;
  title: string;
  input: string;
  output: string;
  isPublic?: boolean;
  author?: string;
}

const AdmissionNoteApp = () => {
  // State
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [inputText, setInputText] = useState('');
  const [specialty, setSpecialty] = useState('General Medicine (一般內科)');
  
  // Data
  const defaultExamples: ExampleTemplate[] = [
    {
      id: 'default-1',
      title: '範例 1 (胸痛 - 嚴格全稱版)',
      input: '50yo man chest pain since 2am, heavy pressure, radiates to left arm. sweating. hx htn dm. took aspirin at home.',
      output: '50 year old male with a past medical history of hypertension and type 2 diabetes mellitus presents with acute onset substernal chest pain starting at 02:00 today. The patient describes the pain as heavy pressure radiating to the left arm, associated with diaphoresis. Symptoms started while at rest. He took aspirin 81 mg one dose at home without relief. Denies dyspnea, palpitations, or syncope.\n\nVital Signs: Blood Pressure 150/90 mmHg, Heart Rate 98 beats per minute, Respiratory Rate 20 breaths per minute, Oxygen Saturation 98% on Room Air.\nPhysical Examination: Alert, diaphoretic, regular rhythm, clear lungs.\nElectrocardiogram: ST segment depression in leads V4-V6.'
    }
  ];
  const [privateExamples, setPrivateExamples] = useState<ExampleTemplate[]>(defaultExamples);
  const [publicExamples, setPublicExamples] = useState<ExampleTemplate[]>([]);
  const [userApiKey, setUserApiKey] = useState('');
  
  // UI
  const [generatedNote, setGeneratedNote] = useState('');
  const [missingInfo, setMissingInfo] = useState([]);
  const [ddx, setDdx] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [activeTab, setActiveTab] = useState('note');
  const [showSettings, setShowSettings] = useState(false);
  const [isCloudLoading, setIsCloudLoading] = useState(true);

  // 科別清單
  const specialties = [
    "General Medicine (一般內科)",
    "General Surgery (一般外科)",
    "OB-GYN (婦產科)",
    "Pediatrics (小兒科)",
    "Emergency (急診)"
  ];

  // --- CLOUD SYNC LOGIC ---
  useEffect(() => {
    if (!auth) {
      setIsCloudLoading(false);
      loadLocalData();
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      setIsCloudLoading(true);
      
      subscribeToPublicTemplates();

      if (currentUser) {
        await loadPrivateData(currentUser.uid);
      } else {
        loadLocalData();
      }
      setIsCloudLoading(false);
    });
    return () => unsubscribe();
  }, []);

  const subscribeToPublicTemplates = () => {
    if (!db) return;
    try {
      const q = query(collection(db, 'artifacts', APP_ID, 'public', 'data', 'templates'));
      const unsubscribe = onSnapshot(q, (snapshot) => {
        const pubs: ExampleTemplate[] = [];
        snapshot.forEach((doc) => {
          pubs.push({ id: doc.id, ...doc.data() } as ExampleTemplate);
        });
        setPublicExamples(pubs);
      }, (err) => {
        console.warn("Public templates access denied or failed:", err);
      });
      return unsubscribe;
    } catch (e) {
      console.error("Setup public listener failed", e);
    }
  };

  const loadPrivateData = async (uid: string) => {
    if (!db) return;
    try {
      const docRef = doc(db, "users", uid); 
      const docSnap = await getDoc(docRef);
      if (docSnap.exists()) {
        const data = docSnap.data();
        if (data.examples) setPrivateExamples(data.examples);
        if (data.apiKey) setUserApiKey(data.apiKey);
      }
    } catch (e) {
      console.error("Cloud load error:", e);
    }
  };

  const loadLocalData = () => {
    const localKey = localStorage.getItem('my_gemini_api_key');
    const localExamples = localStorage.getItem('my_custom_examples_v2');
    if (localKey) setUserApiKey(localKey);
    if (localExamples) {
        try { setPrivateExamples(JSON.parse(localExamples)); } catch(e){}
    }
  };

  const savePrivateSettings = async (newExamples: ExampleTemplate[], newKey: string) => {
    localStorage.setItem('my_custom_examples_v2', JSON.stringify(newExamples));
    localStorage.setItem('my_gemini_api_key', newKey);

    if (user && db) {
      try {
        await setDoc(doc(db, "users", user.uid), {
          examples: newExamples,
          apiKey: newKey,
          lastUpdated: new Date().toISOString()
        });
      } catch (e) {
        console.error("Private save error:", e);
      }
    }
  };

  const handleLogin = async () => {
    if (!auth) return;
    try { await signInWithPopup(auth, googleProvider); } 
    catch (e) { console.error(e); alert("登入失敗：請檢查 Firebase 網域白名單設定"); }
  };

  const handleLogout = async () => {
    if (!auth) return;
    await signOut(auth);
    setPrivateExamples(defaultExamples);
    setUserApiKey('');
    alert("已登出");
  };

  // --- ACTIONS ---
  const addPrivateExample = () => {
    const newEx = [...privateExamples, { id: Date.now().toString(), title: '新範本', input: '', output: '' }];
    setPrivateExamples(newEx);
    savePrivateSettings(newEx, userApiKey);
  };

  const updatePrivateExample = (id: string, field: keyof ExampleTemplate, value: string) => {
    const newEx = privateExamples.map(ex => ex.id === id ? { ...ex, [field]: value } : ex);
    setPrivateExamples(newEx);
    savePrivateSettings(newEx, userApiKey); 
  };

  const deletePrivateExample = (id: string) => {
    if (!window.confirm("確定刪除此私人範本？")) return;
    const newEx = privateExamples.filter(ex => ex.id !== id);
    setPrivateExamples(newEx);
    savePrivateSettings(newEx, userApiKey);
  };

  const shareToPublic = async (ex: ExampleTemplate) => {
    if (!user || !db) { alert("請先登入"); return; }
    if (!window.confirm(`確定要將「${ex.title}」公開給所有人使用嗎？`)) return;
    try {
      await addDoc(collection(db, 'artifacts', APP_ID, 'public', 'data', 'templates'), {
        title: ex.title,
        input: ex.input,
        output: ex.output,
        author: user.email?.split('@')[0] || 'Anonymous',
        isPublic: true,
        createdAt: new Date().toISOString()
      });
      alert("發布成功！");
    } catch (e) {
      console.error(e);
      alert("發布失敗，可能權限不足");
    }
  };

  const deletePublicExample = async (id: string) => {
    if (!user || !db) return;
    if (!window.confirm("確定要移除此公用範本嗎？")) return;
    try {
      await deleteDoc(doc(db, 'artifacts', APP_ID, 'public', 'data', 'templates', id));
    } catch (e) {
      console.error(e);
      alert("刪除失敗");
    }
  };

  const copyPublicToPrivate = (ex: ExampleTemplate) => {
    const newEx = [...privateExamples, { ...ex, id: Date.now().toString(), title: `${ex.title} (Copy)`, isPublic: false }];
    setPrivateExamples(newEx);
    savePrivateSettings(newEx, userApiKey);
    alert("已複製到私人範本！");
  };

  const textareaRef = useRef(null);
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = textareaRef.current.scrollHeight + 'px';
    }
  }, [inputText]);

  const appendText = (text) => setInputText(prev => prev + (prev ? '\n\n' : '') + text);

  // --- GENERATE LOGIC ---
  const handleGenerate = async () => {
    if (!inputText.trim()) return;
    if (!userApiKey) { setError("請先設定 API Key"); return; }
    setLoading(true); setError(null);
    
    try {
      let specialtyContext = `You are an experienced ${specialty} physician.`;
      const allExamples = [...privateExamples, ...publicExamples];

      const fewShotString = allExamples.map((ex, idx) => `
      === Example ${idx + 1} (${ex.isPublic ? 'Public' : 'Private'}): ${ex.title} ===
      Input:
      "${ex.input}"
      Output Style:
      "${ex.output}"
      `).join('\n\n');
      
      const systemPrompt = `
        ${specialtyContext}
        You are an expert medical scribe.
        
        TASK 1: GENERATE ADMISSION NOTE
        - Convert the input into a professional Admission Note.
        - **CRITICAL STYLE RULE**: Use the "Output Style" from the examples below as your source of truth.
        - If examples use full terms (e.g. "blood pressure"), you MUST use full terms.
        
        --- USER EXAMPLES ---
        ${fewShotString}
        --- END EXAMPLES ---

        TASK 2: GENERATE ANALYSIS
        - Generate "Differential Diagnosis" & "Missing Information" in JSON format.

        OUTPUT JSON: { "admission_note": "...", "missing_information": [], "differential_diagnosis": [] }
      `;

      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-09-2025:generateContent?key=${userApiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: `Input Data: ${inputText}` }] }],
          systemInstruction: { parts: [{ text: systemPrompt }] },
          generationConfig: { responseMimeType: "application/json" }
        })
      });

      if (!response.ok) throw new Error("API Error");
      const result = await response.json();
      const content = JSON.parse(result.candidates?.[0]?.content?.parts?.[0]?.text);
      setGeneratedNote(content.admission_note);
      setMissingInfo(content.missing_information || []);
      setDdx(content.differential_diagnosis || []);
    } catch (err) {
      console.error(err);
      setError("生成失敗：請檢查 API Key、網路或輸入內容");
    } finally {
      setLoading(false);
    }
  };

  const copyToClipboard = () => {
    const textArea = document.createElement("textarea");
    textArea.value = generatedNote;
    document.body.appendChild(textArea);
    textArea.select();
    document.execCommand('copy');
    document.body.removeChild(textArea);
  };

  // --- MISSING CONFIG SCREEN ---
  if (!firebaseConfig.apiKey || !auth) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 font-sans">
        <div className="bg-white max-w-lg w-full rounded-xl shadow-lg border border-slate-200 overflow-hidden">
          <div className="bg-red-50 p-6 border-b border-red-100 flex items-center">
            <AlertCircle className="w-8 h-8 text-red-500 mr-4" />
            <div>
              <h2 className="text-xl font-bold text-red-800">尚未設定 Firebase</h2>
              <p className="text-sm text-red-600 mt-1">App 無法啟動，因為 Config 遺失或格式錯誤。</p>
            </div>
          </div>
          <div className="p-6 space-y-4">
            <p className="text-slate-600 leading-relaxed text-sm">
              請檢查 <code>src/App.tsx</code> 第 18 行附近的 <code>firebaseConfig</code>。
              <br/><br/>
              **正確格式範例：**
            </p>
            <div className="bg-slate-100 p-4 rounded-lg font-mono text-xs text-slate-700 overflow-x-auto">
              const firebaseConfig = &#123;<br/>
              &nbsp;&nbsp;apiKey: "AIzaSy...",<br/>
              &nbsp;&nbsp;authDomain: "my-app.firebaseapp.com",<br/>
              &nbsp;&nbsp;...<br/>
              &#125;;
            </div>
          </div>
        </div>
      </div>
    );
  }

  // --- MAIN RENDER ---
  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 font-sans pb-10 relative">
      
      {/* Settings Modal */}
      {showSettings && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-4xl max-h-[95vh] flex flex-col">
            <div className="p-5 border-b border-slate-200 flex justify-between items-center bg-slate-50 rounded-t-xl">
              <h3 className="font-bold text-lg text-slate-800 flex items-center">
                <Settings className="w-5 h-5 mr-2 text-blue-600" />
                設定 & 範本庫
              </h3>
              <button onClick={() => setShowSettings(false)}><X className="w-6 h-6 text-slate-400" /></button>
            </div>
            
            <div className="flex-1 overflow-y-auto bg-slate-50/50 p-6 space-y-8">
              {/* Login Banner */}
              <div className={`p-4 rounded-lg border flex items-center justify-between ${user ? 'bg-green-50 border-green-200' : 'bg-orange-50 border-orange-200'}`}>
                <div className="flex items-center">
                  <Cloud className={`w-5 h-5 mr-3 ${user ? 'text-green-600' : 'text-orange-400'}`} />
                  <div>
                    <div className="font-bold text-sm text-slate-700">
                      {user ? `已登入: ${user.email}` : "登入以啟用雲端同步"}
                    </div>
                  </div>
                </div>
                {user ? (
                  <button onClick={handleLogout} className="px-3 py-1.5 bg-white border border-slate-200 text-slate-600 text-xs rounded hover:bg-slate-50">登出</button>
                ) : (
                  <button onClick={handleLogin} className="px-3 py-1.5 bg-blue-600 text-white text-xs rounded hover:bg-blue-700 flex items-center">
                    <LogIn className="w-3 h-3 mr-1" /> Google 登入
                  </button>
                )}
              </div>

              {/* API Key */}
              <div className="bg-white p-4 rounded-xl border border-slate-200">
                 <label className="block text-xs font-bold text-slate-500 mb-2 uppercase">Gemini API Key (Private)</label>
                 <input 
                    type="password" 
                    value={userApiKey}
                    onChange={(e) => { setUserApiKey(e.target.value); savePrivateSettings(privateExamples, e.target.value); }}
                    placeholder="AIza..."
                    className="w-full p-2 text-sm border border-slate-300 rounded focus:ring-2 focus:ring-blue-500 outline-none"
                 />
              </div>

              {/* PUBLIC LIBRARY */}
              <div>
                <h4 className="flex items-center text-sm font-bold text-indigo-700 mb-3 uppercase tracking-wider">
                  <Globe className="w-4 h-4 mr-2" /> 公用範本庫 (Shared)
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {publicExamples.length === 0 && (
                    <div className="col-span-2 text-center py-6 text-slate-400 text-sm border-2 border-dashed border-slate-200 rounded-xl">
                      目前沒有公用範本。請從下方的私人區分享一個上來！
                    </div>
                  )}
                  {publicExamples.map((ex) => (
                    <div key={ex.id} className="bg-indigo-50/50 border border-indigo-100 rounded-xl p-4 shadow-sm relative group">
                      <div className="flex justify-between items-start mb-2">
                         <div>
                           <div className="font-bold text-indigo-900 text-sm">{ex.title}</div>
                           <div className="text-xs text-indigo-400">By {ex.author}</div>
                         </div>
                         <div className="flex space-x-1">
                           <button onClick={() => copyPublicToPrivate(ex)} className="p-1.5 bg-white text-indigo-600 rounded hover:bg-indigo-600 hover:text-white transition-colors border border-indigo-200" title="複製到私人區">
                             <DownloadCloud className="w-4 h-4" />
                           </button>
                           {user && (
                             <button onClick={() => deletePublicExample(ex.id)} className="p-1.5 bg-white text-slate-400 rounded hover:bg-red-500 hover:text-white transition-colors border border-slate-200" title="刪除">
                               <Trash2 className="w-4 h-4" />
                             </button>
                           )}
                         </div>
                      </div>
                      <div className="text-xs text-slate-600 line-clamp-3 font-mono bg-white p-2 rounded border border-indigo-50">
                        {ex.output}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <hr className="border-slate-200" />

              {/* PRIVATE TEMPLATES */}
              <div>
                <h4 className="flex items-center text-sm font-bold text-slate-700 mb-3 uppercase tracking-wider">
                  <Lock className="w-4 h-4 mr-2" /> 我的私人範本 (Private)
                </h4>
                <div className="space-y-4">
                  {privateExamples.map((ex) => (
                    <div key={ex.id} className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
                      <div className="bg-slate-100 px-4 py-2 border-b border-slate-200 flex justify-between items-center">
                        <input className="bg-transparent font-bold text-sm w-1/2 outline-none" value={ex.title} onChange={(e) => updatePrivateExample(ex.id, 'title', e.target.value)} />
                        <div className="flex items-center space-x-2">
                           <button onClick={() => shareToPublic(ex)} className="flex items-center px-2 py-1 text-xs font-medium text-indigo-600 bg-indigo-50 rounded hover:bg-indigo-100 border border-indigo-200 transition-colors">
                              <Share2 className="w-3 h-3 mr-1" /> 分享到公用區
                           </button>
                           <button onClick={() => deletePrivateExample(ex.id)} className="text-slate-400 hover:text-red-500 p-1"><Trash2 className="w-4 h-4" /></button>
                        </div>
                      </div>
                      <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                        <textarea className="h-32 p-2 text-xs font-mono border rounded bg-slate-50 resize-none" value={ex.input} onChange={(e) => updatePrivateExample(ex.id, 'input', e.target.value)} placeholder="Input..." />
                        <textarea className="h-32 p-2 text-xs font-mono border rounded bg-emerald-50/30 resize-none" value={ex.output} onChange={(e) => updatePrivateExample(ex.id, 'output', e.target.value)} placeholder="Output..." />
                      </div>
                    </div>
                  ))}
                  <button onClick={addPrivateExample} className="w-full py-3 border-2 border-dashed border-slate-300 rounded-xl text-slate-500 text-sm hover:text-blue-600 hover:bg-blue-50 flex justify-center items-center">
                    <FilePlus className="w-4 h-4 mr-2" /> 新增私人範本
                  </button>
                </div>
              </div>
            </div>
            
            <div className="p-5 border-t bg-white rounded-b-xl flex justify-end">
              <button onClick={() => setShowSettings(false)} className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm font-medium">完成 (Done)</button>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <div className="bg-blue-600 p-2 rounded-lg"><Stethoscope className="w-6 h-6 text-white" /></div>
            <h1 className="text-xl font-bold text-slate-900">AI Note <span className="text-xs font-normal text-white bg-indigo-500 px-1.5 py-0.5 rounded-full ml-1">Team</span></h1>
          </div>
          <div className="flex items-center space-x-2">
            {isCloudLoading ? (
               <Loader2 className="w-5 h-5 animate-spin text-slate-400" />
            ) : (
               <div className="hidden sm:flex items-center text-xs text-indigo-600 bg-indigo-50 px-2 py-1 rounded-full border border-indigo-200 mr-2">
                 <Users className="w-3 h-3 mr-1" /> Team Sync
               </div>
            )}

            <button onClick={() => setShowSettings(true)} className="flex items-center px-3 py-2 text-sm font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors border border-slate-200">
              <Settings className="w-5 h-5 sm:mr-1.5" />
              <span className="hidden sm:inline">設定</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto p-4 grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Input */}
        <div className="flex flex-col gap-4 h-[calc(100vh-6rem)] lg:sticky lg:top-24">
          <div className="flex flex-col bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden flex-1">
            <div className="p-3 border-b border-slate-100 bg-slate-50 flex justify-between items-center">
              <h2 className="font-semibold flex items-center text-slate-700 text-sm"><FileText className="w-4 h-4 mr-2 text-blue-600" /> 病人資訊 (Input)</h2>
              <div className="relative">
                 <Activity className="absolute left-2 top-2 h-4 w-4 text-slate-400 pointer-events-none" />
                 <select value={specialty} onChange={(e) => setSpecialty(e.target.value)} className="pl-8 pr-8 py-1 text-xs border border-slate-300 rounded focus:ring-blue-500 outline-none appearance-none bg-white cursor-pointer w-auto max-w-full">
                  {specialties.map(s => <option key={s} value={s}>{s}</option>)}
                 </select>
                 <ChevronDown className="absolute right-2 top-2 h-4 w-4 text-slate-400 pointer-events-none" />
              </div>
            </div>
            <textarea ref={textareaRef} className="flex-1 p-4 resize-none outline-none text-base placeholder:text-slate-300" placeholder="請輸入病人資訊..." value={inputText} onChange={(e) => setInputText(e.target.value)} />
            <div className="p-4 border-t bg-white">
              <button onClick={handleGenerate} disabled={loading || !inputText.trim()} className={`w-full py-3 rounded-lg font-medium flex justify-center transition-all ${loading ? 'bg-slate-100 text-slate-400' : generatedNote ? 'bg-indigo-600 text-white' : 'bg-blue-600 text-white'}`}>
                {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : generatedNote ? "更新 (Update)" : "生成病歷"}
              </button>
            </div>
          </div>
        </div>

        {/* Output */}
        <div className="flex flex-col gap-4 h-full min-h-[600px]">
           <div className="flex bg-slate-200 p-1 rounded-lg self-start">
            <button onClick={() => setActiveTab('note')} className={`px-4 py-1.5 rounded text-sm font-medium ${activeTab === 'note' ? 'bg-white text-blue-600 shadow' : 'text-slate-500'}`}>Note</button>
            <button onClick={() => setActiveTab('analysis')} className={`px-4 py-1.5 rounded text-sm font-medium ${activeTab === 'analysis' ? 'bg-white text-indigo-600 shadow' : 'text-slate-500'}`}>Analysis</button>
          </div>
          <div className="flex-1 bg-white rounded-xl shadow border border-slate-200 overflow-hidden flex flex-col relative">
            {error && <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-white/90 text-red-500"><p>{error}</p><button onClick={() => setError(null)} className="underline mt-2">Close</button></div>}
            
            {activeTab === 'note' ? (
              <div className="flex flex-col h-full">
                <div className="p-3 border-b bg-slate-50 flex justify-between"><span className="text-xs font-bold text-slate-500">OUTPUT</span> {generatedNote && <button onClick={copyToClipboard} className="text-xs border px-2 py-1 rounded bg-white"><Clipboard className="w-3 h-3" /></button>}</div>
                <textarea className="flex-1 p-6 resize-none outline-none font-mono text-sm leading-relaxed" value={generatedNote} onChange={(e) => setGeneratedNote(e.target.value)} />
              </div>
            ) : (
              <div className="p-4 space-y-4 overflow-y-auto">
                <div><h3 className="font-bold text-indigo-900 text-sm mb-2">DDx (鑑別診斷)</h3>{ddx.length ? ddx.map((i,x)=><div key={x} className="bg-slate-50 p-2 mb-2 rounded border"><div className="font-bold text-sm">{i.name}</div><div className="text-xs text-slate-500">{i.reasoning}</div></div>) : <p className="text-xs text-slate-400">No data</p>}</div>
                <div><h3 className="font-bold text-amber-900 text-sm mb-2">Missing (建議詢問)</h3>{missingInfo.length ? missingInfo.map((i,x)=><div key={x} className="text-sm bg-amber-50 p-2 mb-1 rounded text-amber-800 cursor-pointer" onClick={() => appendText(`[${i}] `)}>{i}</div>) : <p className="text-xs text-slate-400">No data</p>}</div>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};

// 匯出整個元件，並包覆 Error Boundary
export default class AppErrorBoundary extends React.Component {
  componentDidCatch(error, errorInfo) {
    console.error("Uncaught error:", error, errorInfo);
  }
  render() {
    return (
      <ErrorBoundary>
        <AdmissionNoteApp />
      </ErrorBoundary>
    );
  }
}