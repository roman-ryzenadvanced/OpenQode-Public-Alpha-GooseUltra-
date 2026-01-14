import React, { useMemo, useState, useEffect, useRef } from 'react';
import { useOrchestrator } from '../orchestrator';
import { Icons } from '../constants';
import { GlobalMode, OrchestratorState, TabId } from '../types';
import { undoLastChange } from '../services/ContextEngine';
import { motion } from 'framer-motion';

// --- View: Preview (Arc-Style) ---
export const PreviewView = () => {
    const { state, dispatch } = useOrchestrator();
    const [device, setDevice] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
    const [previewUrl, setPreviewUrl] = useState<string>('');
    const [iframeKey, setIframeKey] = useState(0);
    const [isLoading, setIsLoading] = useState(true);
    const loadingTimeoutRef = useRef<NodeJS.Timeout | null>(null);

    // Circle Memory Feature - Overlay-based selection
    const [circleMemoryMode, setCircleMemoryMode] = useState(false);
    const [isDrawing, setIsDrawing] = useState(false);
    const [selectionBox, setSelectionBox] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
    const [selectionStart, setSelectionStart] = useState<{ x: number; y: number } | null>(null);
    const [showSaveDialog, setShowSaveDialog] = useState(false);
    const [memoryNote, setMemoryNote] = useState('');
    const containerRef = useRef<HTMLDivElement>(null);
    const iframeRef = useRef<HTMLIFrameElement>(null);

    // Handle mouse down to start selection
    const handleSelectionStart = (e: React.MouseEvent) => {
        if (!circleMemoryMode || !containerRef.current) return;
        const rect = containerRef.current.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        setSelectionStart({ x, y });
        setSelectionBox({ x, y, width: 0, height: 0 });
        setIsDrawing(true);
    };

    // Handle mouse move to update selection
    const handleSelectionMove = (e: React.MouseEvent) => {
        if (!isDrawing || !selectionStart || !containerRef.current) return;
        const rect = containerRef.current.getBoundingClientRect();
        const currentX = e.clientX - rect.left;
        const currentY = e.clientY - rect.top;

        const x = Math.min(selectionStart.x, currentX);
        const y = Math.min(selectionStart.y, currentY);
        const width = Math.abs(currentX - selectionStart.x);
        const height = Math.abs(currentY - selectionStart.y);

        setSelectionBox({ x, y, width, height });
    };

    // Handle mouse up to finish selection
    const handleSelectionEnd = () => {
        if (!isDrawing) return;
        setIsDrawing(false);

        if (selectionBox && selectionBox.width > 20 && selectionBox.height > 20) {
            setShowSaveDialog(true);
        } else {
            setSelectionBox(null);
        }
    };

    // Save selection to memory
    const handleSaveToMemory = async () => {
        if (!selectionBox || !state.activeProject?.id) return;
        const { addMemory } = await import('../services/automationService');

        const description = memoryNote.trim() || `UI Region at (${Math.round(selectionBox.x)}, ${Math.round(selectionBox.y)})`;

        await addMemory(state.activeProject.id, {
            scope: 'project',
            key: `Visual Selection: ${description.substring(0, 50)}`,
            value: `User selected area: ${description}. Position: x=${Math.round(selectionBox.x)}, y=${Math.round(selectionBox.y)}, size: ${Math.round(selectionBox.width)}x${Math.round(selectionBox.height)}px. This area should be preserved or referenced in future modifications.`,
            type: 'preference',
            confidence: 0.95,
            source: 'circle-memory'
        });

        setSelectionBox(null);
        setShowSaveDialog(false);
        setMemoryNote('');
        setCircleMemoryMode(false);
    };

    // Cancel selection
    const handleCancelSelection = () => {
        setSelectionBox(null);
        setShowSaveDialog(false);
        setMemoryNote('');
    };

    // AI Visual Health Check Feature
    const [isAnalyzing, setIsAnalyzing] = useState(false);
    const [healthReport, setHealthReport] = useState<{
        status: 'healthy' | 'issues' | 'broken';
        issues: string[];
        repairPlan: string;
    } | null>(null);
    const [showRepairDialog, setShowRepairDialog] = useState(false);
    const [hasPreviewIssues, setHasPreviewIssues] = useState(false);

    // Auto-detect potential issues when preview content changes
    useEffect(() => {
        const htmlContent = state.files['index.html'] || '';
        if (!htmlContent) {
            setHasPreviewIssues(false);
            return;
        }

        // Quick heuristic checks for common issues - make these sensitive
        const topContent = htmlContent.substring(0, 2000);
        const suspectIssues = [
            // CDATA visible
            htmlContent.includes('<![CDATA[') || htmlContent.includes(']]>'),
            // Missing structure
            !htmlContent.toLowerCase().includes('<!doctype') && !htmlContent.toLowerCase().includes('<html'),
            // Raw tag fragments visible (like "head>" or "body>" without < before)
            /[^<]head>/i.test(topContent) || /[^<]body>/i.test(topContent) || /[^<]html>/i.test(topContent),
            // Excessive class= patterns in visible text
            (htmlContent.match(/[^<]class=["']/gi) || []).length > 10,
            // Very short content (likely broken)
            htmlContent.length < 300 && htmlContent.includes('<'),
            // Starts with > instead of <
            topContent.includes('>') && !topContent.includes('<'),
            // Double-escaped
            htmlContent.includes('&lt;') || htmlContent.includes('&gt;'),
        ];

        setHasPreviewIssues(suspectIssues.some(Boolean));
    }, [state.files, state.activeProject]);

    const runAIHealthCheck = async () => {
        if (!state.files['index.html']) {
            alert('No preview content to analyze');
            return;
        }

        setIsAnalyzing(true);
        setHealthReport(null);

        try {
            const htmlContent = state.files['index.html'] || '';
            const cssContent = state.files['style.css'] || '';

            // Analyze content for common issues
            const issues: string[] = [];

            // Check 1: CDATA sections visible (sign of improper parsing)
            if (htmlContent.includes('<![CDATA[') || htmlContent.includes(']]>')) {
                issues.push('CDATA sections present - script content not properly wrapped');
            }

            // Check 2: Multiple consecutive class= or style= references (raw code visible)
            const classAttrCount = (htmlContent.match(/class=["']/gi) || []).length;
            const visibleClassPatterns = (htmlContent.match(/[^<]class=["'][^"']+["']/gi) || []).length;
            if (visibleClassPatterns > 10) {
                issues.push('Excessive class attributes detected as visible text - HTML not rendering');
            }

            // Check 3: HTML tag-like content visible as text (e.g., "head>" or "div class=")
            const brokenTagPatterns = [
                /[^<]head>/i,       // head> without < before it
                /[^<]body>/i,       // body> without <
                /[^<]html>/i,       // html> without <
                /[^<]script>/i,     // script> without <
                /[^<]style>/i,      // style> without <
                /\sclass=["']/,     // class=" not inside a tag context
            ];
            for (const pattern of brokenTagPatterns) {
                if (pattern.test(htmlContent.substring(0, 3000))) {
                    issues.push('Raw HTML tag fragments visible as text - rendering broken');
                    break;
                }
            }

            // Check 4: Missing DOCTYPE or HTML structure
            if (!htmlContent.toLowerCase().includes('<!doctype') && !htmlContent.toLowerCase().includes('<html')) {
                issues.push('Missing proper HTML document structure');
            }

            // Check 5: CSS not loading (no styles inline or external)
            if (!htmlContent.includes('<style') && !htmlContent.includes('.css') && !cssContent) {
                issues.push('No CSS styling detected - page may appear unstyled');
            }

            // Check 6: Double-escaped HTML entities
            if (htmlContent.includes('&lt;') || htmlContent.includes('&gt;')) {
                issues.push('HTML entities visible - content may be double-escaped');
            }

            // Check 7: Very long lines without whitespace (minified mess visible as text)
            const lines = htmlContent.split('\n');
            const veryLongVisibleLines = lines.filter(l => l.length > 500 && !l.includes('base64') && l.includes('class=')).length;
            if (veryLongVisibleLines > 3) {
                issues.push('Minified code visible as text instead of rendered HTML');
            }

            // Check 8: Corrupted structure - Opening without closing in wrong places
            const topContent = htmlContent.substring(0, 500);
            if (topContent.includes('>') && !topContent.includes('<')) {
                issues.push('Malformed HTML - closing angle brackets without opening tags at start');
            }

            // Determine status - be more aggressive marking as broken
            const status = issues.length === 0 ? 'healthy' : issues.length <= 2 ? 'issues' : 'broken';

            // Generate repair plan using AI if issues found
            let repairPlan = '';
            if (issues.length > 0 && (window as any).electron) {
                // LAYER 5: Context Preservation - Include original prompt
                const originalPrompt = state.activeProject?.originalPrompt || '';
                const projectDescription = state.activeProject?.description || 'web application';

                const repairPrompt = `You are fixing a broken web application preview. 

## CRITICAL: ORIGINAL USER REQUEST (MUST be implemented exactly)
"${originalPrompt || projectDescription}"

This is what the user originally asked for. Your repair plan MUST result in THIS exact concept being built correctly. Do NOT change the concept, idea, or design intent.

## DETECTED ISSUES:
${issues.map((i, idx) => `${idx + 1}. ${i}`).join('\n')}

## CURRENT BROKEN HTML (first 2000 chars):
${htmlContent.substring(0, 2000)}

## YOUR TASK:
Generate a REPAIR PLAN in markdown format that:
1. Explains what went WRONG with the rendering (briefly)
2. Lists the SPECIFIC technical fixes needed to make the HTML render correctly
3. MAINTAINS the original user request: "${originalPrompt || projectDescription}"
4. Describes what the WORKING version should look like (matching the original request)

IMPORTANT: The repaired version must implement the EXACT same concept as the original request. Do NOT change the idea, just fix the broken HTML/CSS.

Start with "# 🔧 Repair Plan" and be concise.`;

                await new Promise<void>((resolve) => {
                    let buffer = '';
                    (window as any).electron.startChat([
                        { role: 'system', content: 'You are a UI debugging expert. Generate a clear, actionable repair plan that PRESERVES the original user request. Never change the concept, only fix technical issues.' },
                        { role: 'user', content: repairPrompt }
                    ], 'qwen-coder-plus');

                    (window as any).electron.onChatChunk((chunk: string) => {
                        buffer += chunk;
                    });

                    (window as any).electron.onChatComplete((response: string) => {
                        repairPlan = response;
                        (window as any).electron.removeChatListeners();
                        resolve();
                    });

                    (window as any).electron.onChatError(() => {
                        repairPlan = `# 🔧 Suggested Fixes\n\n${issues.map(i => `- Fix: ${i}`).join('\n')}\n\nPlease rebuild with clearer instructions.`;
                        (window as any).electron.removeChatListeners();
                        resolve();
                    });
                });
            }

            setHealthReport({ status, issues, repairPlan });
            if (issues.length > 0) {
                setShowRepairDialog(true);
            }
        } catch (e) {
            console.error('Health check failed', e);
        } finally {
            setIsAnalyzing(false);
        }
    };

    const applyRepairPlan = () => {
        if (!healthReport?.repairPlan) return;

        // Navigate to Plan view with the repair plan
        dispatch({ type: 'UPDATE_PLAN', plan: healthReport.repairPlan });
        // LAYER 1 FIX: Transition to PlanReady so "Approve & Build" button appears
        dispatch({ type: 'TRANSITION', to: OrchestratorState.PlanReady });
        dispatch({ type: 'SET_TAB', tab: TabId.Plan });
        setShowRepairDialog(false);
        setHealthReport(null);
    };

    // Safety timeout for loading state
    useEffect(() => {
        if (isLoading) {
            if (loadingTimeoutRef.current) clearTimeout(loadingTimeoutRef.current);
            loadingTimeoutRef.current = setTimeout(() => {
                setIsLoading(false);
            }, 2500); // Force stop loading after 2.5s
        }
        return () => {
            if (loadingTimeoutRef.current) clearTimeout(loadingTimeoutRef.current);
        };
    }, [isLoading, iframeKey]);

    useEffect(() => {
        if ((window as any).electron) {
            const projectId = state.activeProject?.id || 'latest';
            // Async fetch port
            (window as any).electron.getServerPort().then((port: number) => {
                const fullPath = `http://127.0.0.1:${port}/projects/${projectId}/index.html`;
                console.log("[Preview] Using Server:", fullPath);
                setPreviewUrl(fullPath);
                setTimeout(() => setIframeKey(k => k + 1), 100);
            }).catch((err: any) => {
                console.error("Failed to get server port", err);
                // Fallback
                setPreviewUrl(`http://127.0.0.1:45678/projects/${projectId}/index.html`);
            });
        }
    }, [state.activeProject, state.files]);

    const handleRefresh = () => {
        setIsLoading(true);
        setIframeKey(prev => prev + 1);
    };

    const handleUndo = async () => {
        if (!state.activeProject?.id) return;
        if (confirm('Are you sure you want to revert the last change? This will roll back to the previous snapshot.')) {
            setIsLoading(true);
            const restoredFiles = await undoLastChange(state.activeProject.id);
            if (restoredFiles) {
                // Refresh preview
                setIframeKey(k => k + 1);
                // Sync internal state
                dispatch({ type: 'UPDATE_FILES', files: restoredFiles });
                dispatch({ type: 'ADD_LOG', log: { id: Date.now().toString(), timestamp: Date.now(), type: 'system', message: 'Reverted to previous snapshot.' } });
            } else {
                alert('No previous snapshots available to revert to.');
            }
            setIsLoading(false);
        }
    };

    return (
        <div className={`flex-1 flex flex-col bg-[#050505] overflow-hidden ${state.previewMaxMode ? 'p-0' : 'p-4 pt-0'}`}>
            {/* Floating Chrome */}
            <div className={`h-14 bg-zinc-900/80 backdrop-blur-xl border border-white/10 flex items-center px-4 gap-4 shrink-0 shadow-2xl z-20 ${state.previewMaxMode ? 'rounded-none mb-0' : 'rounded-2xl mb-4'}`}>
                <div className="flex gap-2">
                    <button className="p-2 hover:bg-white/10 rounded-full text-zinc-400 hover:text-white transition-colors" title="Back"><Icons.ArrowLeft className="w-4 h-4" /></button>
                    <button className="p-2 hover:bg-white/10 rounded-full text-zinc-400 hover:text-white transition-colors" title="Forward"><Icons.ArrowRight className="w-4 h-4" /></button>
                    <button onClick={handleRefresh} className="p-2 hover:bg-white/10 rounded-full text-zinc-400 hover:text-white transition-colors" title="Reload"><Icons.RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} /></button>
                    <button onClick={handleUndo} className="p-2 hover:bg-white/10 rounded-full text-zinc-400 hover:text-red-400 transition-colors" title="Undo Last Change (Max 15)"><Icons.RotateCcw className="w-3.5 h-3.5" /></button>
                </div>

                <div className="flex-1 max-w-xl mx-auto bg-black/50 border border-white/5 rounded-full h-9 flex items-center justify-center px-4 text-xs text-zinc-400 select-none group focus-within:border-primary/50 transition-all hover:bg-black/80 hover:border-white/10 shadow-inner overflow-hidden text-ellipsis whitespace-nowrap">
                    <Icons.ShieldAlert className="w-3 h-3 mr-2 text-emerald-500 shrink-0" />
                    <span className="text-zinc-300 font-medium truncate">{previewUrl || 'about:blank'}</span>
                </div>

                <div className="flex items-center gap-1 bg-black/40 p-1 rounded-xl border border-white/5">
                    <button onClick={() => setDevice('desktop')} className={`p-1.5 rounded-lg transition-all ${device === 'desktop' ? 'bg-zinc-700 text-white shadow-md' : 'text-zinc-500 hover:text-zinc-300'}`}><Icons.Monitor className="w-4 h-4" /></button>
                    <button onClick={() => setDevice('tablet')} className={`p-1.5 rounded-lg transition-all ${device === 'tablet' ? 'bg-zinc-700 text-white shadow-md' : 'text-zinc-500 hover:text-zinc-300'}`}><Icons.Tablet className="w-4 h-4" /></button>
                    <button onClick={() => setDevice('mobile')} className={`p-1.5 rounded-lg transition-all ${device === 'mobile' ? 'bg-zinc-700 text-white shadow-md' : 'text-zinc-500 hover:text-zinc-300'}`}><Icons.Smartphone className="w-4 h-4" /></button>
                </div>

                {/* Circle Memory Toggle */}
                <button
                    onClick={() => {
                        setCircleMemoryMode(!circleMemoryMode);
                        handleCancelSelection();
                    }}
                    className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-2 ${circleMemoryMode ? 'bg-purple-500 text-white border-purple-400 shadow-[0_0_20px_rgba(168,85,247,0.4)]' : 'bg-white/5 text-zinc-400 border-white/10 hover:bg-white/10 hover:text-zinc-200'}`}
                    title="Circle to Memory: Draw a box to save to context"
                >
                    <Icons.Sparkles className={`w-3.5 h-3.5 ${circleMemoryMode ? 'animate-pulse' : ''}`} />
                    {circleMemoryMode ? 'Drawing...' : 'Circle Memory'}
                </button>

                {/* AI Health Check Button */}
                <button
                    onClick={runAIHealthCheck}
                    disabled={isAnalyzing}
                    className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-2 ${isAnalyzing
                        ? 'bg-orange-500/20 text-orange-300 border-orange-500/30 cursor-wait'
                        : healthReport?.status === 'broken'
                            ? 'bg-red-500/20 text-red-300 border-red-500/30 animate-pulse'
                            : healthReport?.status === 'issues'
                                ? 'bg-yellow-500/20 text-yellow-300 border-yellow-500/30 animate-pulse'
                                : healthReport?.status === 'healthy'
                                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                                    : hasPreviewIssues && !healthReport
                                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/30 animate-pulse shadow-[0_0_15px_rgba(251,191,36,0.3)]'
                                        : 'bg-white/5 text-zinc-400 border-white/10 hover:bg-white/10 hover:text-zinc-200'
                        }`}
                    title={hasPreviewIssues ? "⚠️ Potential issues detected - Click to analyze" : "AI Health Check: Scan for visual issues"}
                >
                    {isAnalyzing ? (
                        <>
                            <Icons.RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            Scanning...
                        </>
                    ) : healthReport?.status === 'broken' ? (
                        <>
                            <Icons.AlertTriangle className="w-3.5 h-3.5" />
                            Issues Found
                        </>
                    ) : healthReport?.status === 'healthy' ? (
                        <>
                            <Icons.CheckCircle className="w-3.5 h-3.5" />
                            Healthy
                        </>
                    ) : hasPreviewIssues ? (
                        <>
                            <Icons.AlertTriangle className="w-3.5 h-3.5" />
                            Check Health
                        </>
                    ) : (
                        <>
                            <Icons.ShieldAlert className="w-3.5 h-3.5" />
                            Health Check
                        </>
                    )}
                </button>


                <button
                    onClick={() => dispatch({ type: 'SET_PREVIEW_MAX_MODE', enabled: !state.previewMaxMode })}
                    className={`ml-2 px-3 py-2 rounded-xl text-xs font-bold border transition-colors ${state.previewMaxMode ? 'bg-primary text-black border-primary/40 hover:bg-emerald-400' : 'bg-white/5 text-zinc-200 border-white/10 hover:bg-white/10'}`}
                    title="Toggle Max Mode"
                >
                    {state.previewMaxMode ? 'Exit Max' : 'Max Mode'}
                </button>
                <button
                    onClick={async () => {
                        if (confirm('Export this frontend as a UX Package for external backend development?')) {
                            const htmlContent = state.files['index.html'] || '';
                            const cssContent = state.files['style.css'] || '';
                            const jsContent = state.files['script.js'] || '';
                            const projectId = state.activeProject?.id || 'unknown_project';

                            if (!htmlContent) {
                                alert('No frontend code found to export.');
                                return;
                            }

                            const uxPackage = {
                                meta: {
                                    project: state.activeProject?.name || "Vibe Project",
                                    exportedAt: new Date().toISOString(),
                                    generator: "Goose Ultra Vibe Engine",
                                    description: "Frontend UX Package for Backend Integration"
                                },
                                files: {
                                    "index.html": htmlContent,
                                    "style.css": cssContent,
                                    "script.js": jsContent
                                },
                                instructions: "This package contains the complete frontend UI. Use this to build the backend logic."
                            };

                            const blob = new Blob([JSON.stringify(uxPackage, null, 2)], { type: 'application/json' });
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = `ux_package_${projectId}.json`;
                            document.body.appendChild(a);
                            a.click();
                            document.body.removeChild(a);
                            URL.revokeObjectURL(url);

                            dispatch({ type: 'ADD_LOG', log: { id: Date.now().toString(), timestamp: Date.now(), type: 'system', message: "UX Package exported successfully." } });
                        }
                    }}
                    className="ml-2 px-3 py-2 rounded-xl text-xs font-bold border border-white/10 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20 hover:text-white transition-colors flex items-center gap-2"
                    title="Download Frontend for Backend Dev"
                >
                    <Icons.Package className="w-3.5 h-3.5" />
                    Generate UX Package
                </button>
            </div>

            {/* Iframe Container with Selection Overlay */}
            <div
                ref={containerRef}
                className="flex-1 flex items-center justify-center overflow-hidden relative bg-zinc-900/50"
                onMouseDown={handleSelectionStart}
                onMouseMove={handleSelectionMove}
                onMouseUp={handleSelectionEnd}
                onMouseLeave={handleSelectionEnd}
            >
                <motion.div
                    layout
                    className={`bg-[#0B0B0C] transition-all duration-500 ease-out shadow-[0_0_100px_rgba(0,0,0,0.5)] overflow-hidden flex flex-col relative ${device === 'mobile' ? 'w-[375px] h-[667px] rounded-[2.5rem] border-[8px] border-zinc-900' :
                        device === 'tablet' ? 'w-[768px] h-[1024px] rounded-[1.5rem] border-[8px] border-zinc-900' :
                            `${state.previewMaxMode ? 'w-full h-full rounded-none border-0' : 'w-full h-full rounded-2xl border border-white/10'}`
                        }`}
                >
                    {previewUrl ? (
                        <>
                            <iframe
                                ref={iframeRef}
                                key={iframeKey}
                                src={`${previewUrl}?t=${iframeKey}`}
                                title="App Preview"
                                className={`w-full h-full border-none bg-[#0B0B0C] ${circleMemoryMode ? 'pointer-events-none' : ''}`}
                                sandbox="allow-scripts allow-same-origin allow-forms"
                                onLoad={() => setIsLoading(false)}
                                onError={() => {
                                    console.error("Iframe failed to load");
                                    setIsLoading(false);
                                }}
                            />
                            {isLoading && (
                                <div className="absolute inset-0 flex items-center justify-center bg-white/90 z-10 backdrop-blur-sm">
                                    <div className="flex flex-col items-center gap-3">
                                        <div className="w-8 h-8 border-2 border-zinc-200 border-t-zinc-800 rounded-full animate-spin" />
                                        <span className="text-zinc-500 text-xs font-medium uppercase tracking-widest">Loading</span>
                                    </div>
                                </div>
                            )}
                        </>
                    ) : (
                        <div className="flex-1 flex items-center justify-center text-zinc-400 bg-[#0B0B0C]">
                            <div className="text-center p-10">
                                <h1 className="text-xl font-bold mb-4 font-display">Initializing Context...</h1>
                            </div>
                        </div>
                    )}
                </motion.div>

                {/* Circle Memory Mode Indicator */}
                {circleMemoryMode && !showSaveDialog && (
                    <div className="absolute top-4 left-1/2 -translate-x-1/2 px-4 py-2 bg-purple-500/90 text-white text-xs font-bold rounded-full shadow-lg flex items-center gap-2 z-20">
                        <Icons.Sparkles className="w-4 h-4" />
                        Click and drag to select an area
                    </div>
                )}

                {/* Selection Box Overlay */}
                {circleMemoryMode && selectionBox && (
                    <div
                        className="absolute border-2 border-dashed border-purple-400 bg-purple-500/20 pointer-events-none z-20 rounded"
                        style={{
                            left: selectionBox.x,
                            top: selectionBox.y,
                            width: selectionBox.width,
                            height: selectionBox.height
                        }}
                    />
                )}

                {/* Save Dialog */}
                {showSaveDialog && selectionBox && (
                    <div className="absolute inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-30">
                        <div className="bg-zinc-900 border border-white/10 rounded-2xl p-6 max-w-md shadow-2xl">
                            <h3 className="text-white font-bold text-lg mb-4 flex items-center gap-2">
                                <Icons.Sparkles className="w-5 h-5 text-purple-400" />
                                Save Selection to Memory
                            </h3>
                            <div className="bg-black/50 rounded-lg p-4 mb-4">
                                <div className="text-purple-300 text-sm mb-2">
                                    Selected area: {Math.round(selectionBox.width)} × {Math.round(selectionBox.height)} px
                                </div>
                                <div className="text-zinc-500 text-xs">
                                    Position: ({Math.round(selectionBox.x)}, {Math.round(selectionBox.y)})
                                </div>
                            </div>
                            <div className="mb-4">
                                <label className="text-xs text-zinc-400 block mb-2">Describe what this area contains:</label>
                                <input
                                    type="text"
                                    value={memoryNote}
                                    onChange={(e) => setMemoryNote(e.target.value)}
                                    placeholder="e.g., 'Hero section', 'Navigation bar', 'Footer design'"
                                    className="w-full bg-black/50 border border-white/10 rounded-lg px-4 py-2 text-white text-sm placeholder-zinc-600 focus:border-purple-500 focus:outline-none"
                                    autoFocus
                                />
                            </div>
                            <div className="flex gap-3">
                                <button
                                    onClick={handleSaveToMemory}
                                    className="flex-1 py-2 bg-purple-500 hover:bg-purple-400 text-white font-bold rounded-lg transition-colors flex items-center justify-center gap-2"
                                >
                                    <Icons.CheckCircle className="w-4 h-4" />
                                    Save to Memory
                                </button>
                                <button
                                    onClick={handleCancelSelection}
                                    className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-bold rounded-lg transition-colors"
                                >
                                    Cancel
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                {/* AI Health Check Repair Dialog */}
                {showRepairDialog && healthReport && (
                    <div className="absolute inset-0 bg-black/70 backdrop-blur-md flex items-center justify-center z-40 animate-fade-in">
                        <div className="bg-zinc-900 border border-white/10 rounded-2xl p-6 max-w-2xl w-full mx-4 shadow-2xl max-h-[80vh] flex flex-col">
                            {/* Header */}
                            <div className="flex items-center justify-between mb-4">
                                <div className="flex items-center gap-3">
                                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${healthReport.status === 'broken'
                                        ? 'bg-red-500/20 text-red-400'
                                        : 'bg-yellow-500/20 text-yellow-400'
                                        }`}>
                                        <Icons.AlertTriangle className="w-5 h-5" />
                                    </div>
                                    <div>
                                        <h3 className="text-white font-bold text-lg">
                                            {healthReport.status === 'broken' ? 'Critical Issues Detected' : 'Issues Found'}
                                        </h3>
                                        <p className="text-zinc-500 text-sm">{healthReport.issues.length} problem{healthReport.issues.length > 1 ? 's' : ''} detected</p>
                                    </div>
                                </div>
                                <button
                                    onClick={() => setShowRepairDialog(false)}
                                    className="p-2 hover:bg-white/10 rounded-lg text-zinc-400 hover:text-white transition-colors"
                                >
                                    <Icons.X className="w-5 h-5" />
                                </button>
                            </div>

                            {/* Issues List */}
                            <div className="bg-black/50 rounded-xl p-4 mb-4 border border-white/5">
                                <div className="text-xs text-zinc-500 uppercase tracking-wider mb-2">Detected Issues:</div>
                                <ul className="space-y-2">
                                    {healthReport.issues.map((issue, i) => (
                                        <li key={i} className="flex items-start gap-2 text-sm">
                                            <span className="text-red-400 mt-0.5">•</span>
                                            <span className="text-zinc-300">{issue}</span>
                                        </li>
                                    ))}
                                </ul>
                            </div>

                            {/* Repair Plan */}
                            {healthReport.repairPlan && (
                                <div className="flex-1 overflow-auto bg-black/30 rounded-xl border border-white/5 p-4 mb-4">
                                    <div className="text-xs text-zinc-500 uppercase tracking-wider mb-3 flex items-center gap-2">
                                        <Icons.Sparkles className="w-3 h-3 text-purple-400" />
                                        AI-Generated Repair Plan:
                                    </div>
                                    <div className="prose prose-invert prose-sm max-w-none text-zinc-300 overflow-auto max-h-64">
                                        <pre className="whitespace-pre-wrap text-xs font-mono bg-black/50 p-3 rounded-lg">
                                            {healthReport.repairPlan}
                                        </pre>
                                    </div>
                                </div>
                            )}

                            {/* Actions */}
                            <div className="flex gap-3 pt-2 border-t border-white/5">
                                <button
                                    onClick={applyRepairPlan}
                                    className="flex-1 py-3 bg-gradient-to-r from-emerald-500 to-primary text-black font-bold rounded-xl transition-all hover:shadow-[0_0_30px_rgba(52,211,153,0.3)] flex items-center justify-center gap-2"
                                >
                                    <Icons.Play className="w-4 h-4" />
                                    Approve & Fix
                                </button>
                                <button
                                    onClick={() => {
                                        applyRepairPlan();
                                        // Switch to edit mode after a short delay
                                        setTimeout(() => {
                                            dispatch({ type: 'SET_TAB', tab: TabId.Plan });
                                        }, 100);
                                    }}
                                    className="px-4 py-3 bg-blue-500/20 text-blue-300 font-bold rounded-xl hover:bg-blue-500/30 transition-colors flex items-center gap-2"
                                >
                                    <Icons.Pencil className="w-4 h-4" />
                                    Edit Plan
                                </button>
                                <button
                                    onClick={() => setShowRepairDialog(false)}
                                    className="px-4 py-3 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-bold rounded-xl transition-colors"
                                >
                                    Dismiss
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

// --- View: Editor (Monaco) ---
export const EditorView = () => {
    const { state, dispatch } = useOrchestrator();

    // Flatten files for list
    const files = Object.entries(state.files);

    // Fallback: If no active file but files exist, select the first one
    const activeFile = state.activeFile || files[0]?.[0] || '';

    const monaco = useMonaco();

    useEffect(() => {
        if (monaco) {
            monaco.editor.defineTheme('goose-dark', {
                base: 'vs-dark',
                inherit: true,
                rules: [],
                colors: {
                    'editor.background': '#0B0B0C',
                }
            });
            monaco.editor.setTheme('goose-dark');
        }
    }, [monaco]);

    return (
        <div className="flex-1 flex flex-col m-4 rounded-2xl border border-white/10 overflow-hidden shadow-2xl bg-[#0B0B0C] backdrop-blur-3xl">
            {/* Top Tab Bar (Replaces duplicate Sidebar Explorer) */}
            <div className="h-10 border-b border-white/5 bg-black/20 flex items-center px-2 gap-1 overflow-x-auto">
                {files.map(([name]) => (
                    <button
                        key={name}
                        onClick={() => dispatch({ type: 'SELECT_FILE', filename: name })}
                        className={`
                            px-4 py-1.5 text-xs font-mono rounded-t-lg border-t-2 transition-all flex items-center gap-2 whitespace-nowrap
                            ${activeFile === name
                                ? 'bg-[#0B0B0C] text-white border-primary border-t-primary'
                                : 'bg-transparent text-zinc-500 border-transparent hover:text-zinc-300 hover:bg-white/5'}
                        `}
                    >
                        <Icons.FileCode className={`w-3 h-3 ${activeFile === name ? 'text-primary' : 'opacity-50'}`} />
                        {name}
                    </button>
                ))}
            </div>

            {/* Monaco Container */}
            <div className="flex-1 relative">
                <Editor
                    height="100%"
                    defaultLanguage="html"
                    language={activeFile.endsWith('.css') ? 'css' : activeFile.endsWith('.js') || activeFile.endsWith('.ts') ? 'javascript' : 'html'}
                    value={state.files[activeFile] || '// Select a file'}
                    theme="goose-dark"
                    options={{
                        minimap: { enabled: false },
                        fontSize: 14,
                        fontFamily: "'JetBrains Mono', monospace",
                        scrollBeyondLastLine: false,
                        padding: { top: 20 },
                        lineNumbers: 'on',
                        renderLineHighlight: 'all',
                    }}
                />
            </div>
        </div>
    );
};

// --- View: Automation (Desktop/Browser) ---
export const AutomationView = () => {
    const { state, dispatch } = useOrchestrator();
    const [subTab, setSubTab] = useState<'desktop' | 'browser'>('desktop');
    const [logs, setLogs] = useState<string[]>([]);
    const [isRunning, setIsRunning] = useState(false);

    const handleRun = async () => {
        if (!state.automation.consentToken) {
            const consent = confirm("Security Gate:\n\nAllow Goose Ultra to control your mouse/keyboard?");
            if (consent) {
                dispatch({ type: 'SET_AUTOMATION_CONFIG', config: { consentToken: "valid-token-123" } });
            } else {
                return;
            }
        }

        setIsRunning(true);
        setLogs(prev => [...prev, `[${subTab.toUpperCase()}] Starting task...`]);
        try {
            if (subTab === 'desktop') {
                await MockComputerDriver.runAction('CLICK', { x: 100, y: 200 });
                setLogs(prev => [...prev, `[DESKTOP] Clicked at 100, 200`]);
                await MockComputerDriver.runAction('TYPE', { text: "Hello World" });
                setLogs(prev => [...prev, `[DESKTOP] Typed "Hello World"`]);
            } else {
                await MockBrowserDriver.navigate("http://localhost:3000");
                setLogs(prev => [...prev, `[BROWSER] Navigated to localhost`]);
                await MockBrowserDriver.assert(".hero-title");
                setLogs(prev => [...prev, `[BROWSER] Asserted .hero-title exists`]);
            }
            setLogs(prev => [...prev, `[${subTab.toUpperCase()}] Task Completed Successfully.`]);
        } catch (e) {
            setLogs(prev => [...prev, `[ERROR] Task Failed.`]);
        } finally {
            setIsRunning(false);
        }
    };

    const isArmed = subTab === 'desktop' ? state.automation.desktopArmed : state.automation.browserArmed;

    return (
        <div className="flex-1 flex flex-col p-6 animate-fade-in gap-6">
            <div className="flex items-center justify-between">
                <div className="glass-float p-1 rounded-xl flex gap-1">
                    <button onClick={() => setSubTab('desktop')} className={`px-5 py-2 rounded-lg text-sm font-bold transition-all ${subTab === 'desktop' ? 'bg-zinc-700 text-white shadow-lg' : 'text-zinc-500 hover:text-zinc-300'}`}>Desktop</button>
                    <button onClick={() => setSubTab('browser')} className={`px-5 py-2 rounded-lg text-sm font-bold transition-all ${subTab === 'browser' ? 'bg-zinc-700 text-white shadow-lg' : 'text-zinc-500 hover:text-zinc-300'}`}>Browser</button>
                </div>

                <div className="flex items-center gap-4 bg-black/40 rounded-full px-4 py-2 border border-white/5">
                    <span className={`text-[10px] uppercase font-bold tracking-widest ${isArmed ? 'text-rose-500 animate-pulse' : 'text-zinc-600'}`}>
                        {isArmed ? 'Armed & Dangerous' : 'Safe Mode'}
                    </span>
                    <button
                        className={`w-10 h-5 rounded-full p-0.5 transition-colors ${isArmed ? 'bg-rose-500' : 'bg-zinc-700'}`}
                        onClick={() => {
                            const payload = subTab === 'desktop' ? { desktopArmed: !state.automation.desktopArmed } : { browserArmed: !state.automation.browserArmed };
                            dispatch({ type: 'SET_AUTOMATION_CONFIG', config: payload });
                        }}
                    >
                        <div className={`w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${isArmed ? 'translate-x-5' : 'translate-x-0'}`} />
                    </button>
                </div>
            </div>

            <div className="flex-1 rounded-3xl bg-[#050505] border border-white/10 flex flex-col relative overflow-hidden shadow-2xl">
                {!isArmed && (
                    <div className="absolute inset-0 bg-black/60 flex items-center justify-center z-10 backdrop-blur-md">
                        <div className="text-center p-10 border border-white/10 rounded-3xl bg-black/80 shadow-[0_0_50px_rgba(0,0,0,0.5)] transform scale-100 hover:scale-105 transition-transform duration-500">
                            <div className="w-16 h-16 rounded-full bg-zinc-900 flex items-center justify-center mx-auto mb-6">
                                <Icons.ShieldAlert className="w-8 h-8 text-zinc-500" />
                            </div>
                            <h4 className="text-white font-display font-bold text-xl mb-2">Automation Locked</h4>
                            <p className="text-zinc-500 text-sm">Arm the system to authorize autonomous actions.</p>
                        </div>
                    </div>
                )}

                <div className="p-4 border-b border-white/5 bg-zinc-900/30 flex justify-between items-center backdrop-blur-sm">
                    <div className="flex gap-2 px-2">
                        <div className="w-3 h-3 rounded-full bg-red-500/20 border border-red-500/50" />
                        <div className="w-3 h-3 rounded-full bg-yellow-500/20 border border-yellow-500/50" />
                        <div className="w-3 h-3 rounded-full bg-green-500/20 border border-green-500/50" />
                    </div>
                    <button
                        disabled={!isArmed || isRunning}
                        onClick={handleRun}
                        className="px-5 py-2 bg-white text-black text-xs font-bold rounded-lg shadow-[0_0_15px_rgba(255,255,255,0.2)] hover:bg-zinc-200 transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:shadow-none"
                    >
                        {isRunning ? 'Executing...' : 'Run Sequence'}
                    </button>
                </div>
                <div className="flex-1 p-6 font-mono text-xs overflow-y-auto space-y-3 bg-[#080808]">
                    {logs.length > 0 ? logs.map((l, i) => (
                        <div key={i} className="flex gap-4 text-zinc-300 group">
                            <span className="text-zinc-700 select-none border-r border-zinc-800 pr-4 w-8 text-right">{(i + 1).toString().padStart(2, '0')}</span>
                            <span className={`${l.includes('ERROR') ? 'text-red-400' : 'text-emerald-400'} font-medium`}>{l}</span>
                        </div>
                    )) : (
                        <div className="h-full flex flex-col items-center justify-center text-zinc-800 gap-4">
                            <Icons.Terminal className="w-12 h-12 opacity-20" />
                            <span className="text-sm font-medium">System Idle</span>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
// --- View: Discover (Skills) ---
export const DiscoverView = () => {
    const { state, dispatch } = useOrchestrator();
    const [subTab, setSubTab] = useState<'catalog' | 'installed'>('catalog');
    const [activeSkill, setActiveSkill] = useState<string | null>(null);
    const [skillInput, setSkillInput] = useState('');
    const [skillOutput, setSkillOutput] = useState<string | null>(null);
    const [isRunning, setIsRunning] = useState(false);
    const [isRefreshing, setIsRefreshing] = useState(false);

    // Skill Service State
    const [catalog, setCatalog] = useState<import('../types').SkillManifest[]>([]);
    const [installed, setInstalled] = useState<import('../types').SkillManifest[]>([]);

    // Import dynamically to avoid circular deps if any, or just use global singleton
    const [service, setService] = useState<any>(null);

    useEffect(() => {
        // Load service and wait for it to fully initialize
        import('../services/skillsService').then(async ({ skillsService }) => {
            await skillsService.ensureLoaded();
            setService(skillsService);
            setCatalog(skillsService.getCatalog());
            setInstalled(skillsService.getInstalled());
        });
    }, []);

    const handleRefresh = async () => {
        if (!service) return;
        setIsRefreshing(true);
        try {
            const newCatalog = await service.refreshCatalogFromUpstream();
            setCatalog([...newCatalog]); // Force refresh
        } catch (e) {
            console.error(e);
            alert("Failed to refresh catalog.");
        } finally {
            setIsRefreshing(false);
        }
    };

    const handleInstall = async (id: string) => {
        if (!service) return;
        try {
            await service.installSkill(id);
            setInstalled([...service.getInstalled()]);
            alert("Skill installed!");
        } catch (e) {
            alert("Install failed");
        }
    };

    const handleUninstall = async (id: string) => {
        if (!service) return;
        await service.uninstallSkill(id);
        setInstalled([...service.getInstalled()]);
    };

    const handleRunSkill = async () => {
        if (!service || !activeSkill) return;
        setIsRunning(true);
        setSkillOutput(null);

        // Parse Inputs (Mock JSON parse for now, UI should generate form based on schema)
        let inputs = {};
        try {
            inputs = skillInput ? JSON.parse(skillInput) : {};
        } catch {
            // If simple string input is expected, wrap it?
            // For P0, we assume user types valid JSON or simple text if schema allows.
            // Let's assume input is raw for mapped fields if simple.
            // We'll pass raw input on a generic 'input' key if JSON fails?
            // Actually contract says inputsSchema is JSON Schema.
            // Fallback:
            inputs = { query: skillInput, expression: skillInput, input: skillInput };
        }

        const runId = Date.now().toString();
        const result = await service.runSkill({
            runId,
            skillId: activeSkill,
            inputs,
            sessionId: 'manual-run',
            context: { projectId: state.activeProject?.id || 'none', personaId: 'user', mode: 'manual' }
        });

        setIsRunning(false);
        if (result.success) {
            setSkillOutput(typeof result.output === 'string' ? result.output : JSON.stringify(result.output, null, 2));
        } else {
            setSkillOutput(`Error: ${result.error}\nLogs: ${result.logs.join('\n')}`);
        }
    };

    const displayedSkills = subTab === 'catalog' ? catalog : installed;

    return (
        <div className="flex-1 p-8 max-w-6xl mx-auto w-full animate-fade-in flex flex-col h-full overflow-hidden">
            <div className="shrink-0 mb-8 flex justify-between items-end">
                <div>
                    <h2 className="text-3xl font-display font-bold text-transparent bg-clip-text bg-gradient-to-r from-purple-400 to-pink-600">Discover Skills</h2>
                    <p className="text-zinc-500 text-sm mt-1">Expand capabilities with Claude Skills & Tools</p>
                </div>
                <div className="flex gap-4">
                    <div className="flex bg-white/5 rounded-full p-1 border border-white/10">
                        <button onClick={() => setSubTab('catalog')} className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all ${subTab === 'catalog' ? 'bg-white text-black' : 'text-zinc-500 hover:text-white'}`}>Catalog</button>
                        <button onClick={() => setSubTab('installed')} className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all ${subTab === 'installed' ? 'bg-white text-black' : 'text-zinc-500 hover:text-white'}`}>Installed ({installed.length})</button>
                    </div>
                </div>
            </div>

            {/* P0: Skills Onboarding Banner */}
            <div className="mb-8 p-6 bg-gradient-to-r from-purple-900/20 to-pink-900/20 border border-purple-500/20 rounded-2xl flex items-center justify-between">
                <div className="flex gap-6">
                    <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                            <span className="w-6 h-6 rounded-full bg-purple-500/20 text-purple-400 flex items-center justify-center text-xs font-bold border border-purple-500/30">1</span>
                            <span className="text-sm font-bold text-white">Browse & Install</span>
                        </div>
                        <p className="text-xs text-zinc-500 ml-8">Find capabilities in Catalog and install them.</p>
                    </div>
                    <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                            <span className="w-6 h-6 rounded-full bg-purple-500/20 text-purple-400 flex items-center justify-center text-xs font-bold border border-purple-500/30">2</span>
                            <span className="text-sm font-bold text-white">Invoke in Chat</span>
                        </div>
                        <p className="text-xs text-zinc-500 ml-8">Propel the agent with <code className="bg-white/10 px-1 rounded text-pink-300">/skill name</code> or use the Tools picker.</p>
                    </div>
                    <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                            <span className="w-6 h-6 rounded-full bg-purple-500/20 text-purple-400 flex items-center justify-center text-xs font-bold border border-purple-500/30">3</span>
                            <span className="text-sm font-bold text-white">Approve & Run</span>
                        </div>
                        <p className="text-xs text-zinc-500 ml-8">Grant permission and watch the agent code, search, or compute.</p>
                    </div>
                </div>
                <div className="h-full w-px bg-white/10 mx-4" />
                <div className="text-xs text-zinc-400 italic max-w-[200px]">
                    "Skills expand my brain. Install 'web-search' to give me eyes on the world."
                </div>
            </div>

            <div className="mb-4 flex justify-between items-center">
                <div className="text-xs text-zinc-500">
                    Source: <a href="https://github.com/anthropics/skills" target="_blank" rel="noreferrer" className="underline hover:text-white">anthropics/skills</a>
                </div>
                {subTab === 'catalog' && (
                    <button onClick={handleRefresh} disabled={isRefreshing} className="flex items-center gap-2 text-xs font-bold text-primary hover:text-emerald-300 disabled:opacity-50">
                        {isRefreshing ? <Icons.RefreshCw className="w-3 h-3 animate-spin" /> : <Icons.Download className="w-3 h-3" />}
                        Refresh Catalog
                    </button>
                )}
            </div>

            <div className="flex-1 flex gap-6 overflow-hidden">
                {/* Skills Grid */}
                <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pb-20 active:cursor-grabbing">
                    {displayedSkills.map(skill => (
                        <button
                            key={skill.id}
                            onClick={() => { setActiveSkill(skill.id); setSkillOutput(null); setSkillInput(''); }}
                            className={`flex flex-col text-left p-5 rounded-2xl border transition-all duration-300 group relative
                                ${activeSkill === skill.id
                                    ? 'bg-white/10 border-primary/50 shadow-[0_0_30px_rgba(52,211,153,0.1)]'
                                    : 'bg-[#0B0B0C] border-white/5 hover:border-white/20 hover:bg-white/5'}
                            `}
                        >
                            <div className="flex justify-between items-start w-full mb-4">
                                <div className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors ${activeSkill === skill.id ? 'bg-primary text-black' : 'bg-zinc-800 text-zinc-400 group-hover:bg-zinc-700 group-hover:text-white'}`}>
                                    <Icons.Terminal className="w-5 h-5" />
                                </div>
                                {installed.some(s => s.id === skill.id) && <span className="text-[10px] bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded-full border border-emerald-500/20">Installed</span>}
                            </div>

                            <h3 className="text-white font-bold mb-1">{skill.name}</h3>
                            <code className="text-[10px] text-zinc-600 font-mono mb-2 block">{skill.id}</code>
                            <p className="text-zinc-500 text-xs leading-relaxed line-clamp-3">{skill.description}</p>

                            <div className="mt-4 pt-4 border-t border-white/5 flex flex-wrap gap-2 w-full">
                                <span className="text-[10px] font-mono text-zinc-600 bg-zinc-900 px-1.5 py-0.5 rounded">{skill.category}</span>
                                {skill.permissions.includes('network') && <span className="text-[10px] font-mono text-amber-500 bg-amber-500/10 px-1.5 py-0.5 rounded">Network</span>}
                            </div>
                        </button>
                    ))}
                    {displayedSkills.length === 0 && (
                        <div className="col-span-full text-center py-20 text-zinc-600">
                            <p>No skills found.</p>
                        </div>
                    )}
                </div>

                {/* Skill Runner Panel (Right Side) */}
                <AnimatePresence>
                    {activeSkill && (
                        <motion.div
                            initial={{ x: 50, opacity: 0 }}
                            animate={{ x: 0, opacity: 1 }}
                            exit={{ x: 50, opacity: 0 }}
                            className="w-96 bg-[#0B0B0C] border border-white/10 rounded-2xl p-6 flex flex-col shadow-2xl relative overflow-hidden"
                        >
                            <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-primary to-transparent opacity-20" />

                            <div className="mb-6">
                                <h3 className="text-lg font-bold text-white mb-1">{catalog.find(s => s.id === activeSkill)?.name || installed.find(s => s.id === activeSkill)?.name}</h3>
                                <div className="flex items-center gap-2 text-zinc-500 text-xs">
                                    <span>{catalog.find(s => s.id === activeSkill)?.version || '1.0.0'}</span>
                                    <span>•</span>
                                    <span>{catalog.find(s => s.id === activeSkill)?.author || 'Author'}</span>
                                </div>
                            </div>

                            <div className="flex-1 flex flex-col gap-4">
                                {subTab === 'catalog' && !service?.isInstalled(activeSkill) ? (
                                    <button onClick={() => handleInstall(activeSkill)} className="w-full py-3 bg-primary text-black font-bold rounded-xl hover:bg-emerald-400 transition-colors shadow-lg">
                                        Install Skill
                                    </button>
                                ) : (
                                    <>
                                        <div className="flex items-center justify-between">
                                            <span className="text-emerald-400 text-xs font-bold uppercase tracking-wider flex items-center gap-1"><Icons.Check className="w-3 h-3" /> Installed</span>
                                            <div className="flex gap-2">
                                                <button onClick={() => {
                                                    navigator.clipboard.writeText(`/skill ${activeSkill}`);
                                                    alert("Copied command: /skill " + activeSkill);
                                                }} className="text-primary text-xs hover:underline" title="Copy Chat Command">Copy '/skill {activeSkill}'</button>
                                                <button onClick={() => handleUninstall(activeSkill)} className="text-rose-500 text-xs hover:underline">Uninstall</button>
                                            </div>
                                        </div>

                                        <div>
                                            <label className="block text-zinc-400 text-xs font-bold uppercase tracking-wider mb-2">Input (JSON/Text)</label>
                                            <textarea
                                                value={skillInput}
                                                onChange={(e) => setSkillInput(e.target.value)}
                                                placeholder={JSON.stringify({ query: "example" }, null, 2)}
                                                className="w-full bg-black/40 border border-white/10 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-primary/50 min-h-[100px] font-mono resize-none"
                                            />
                                        </div>

                                        <button
                                            onClick={handleRunSkill}
                                            disabled={isRunning || !skillInput}
                                            className="w-full py-3 bg-white text-black font-bold rounded-xl hover:bg-zinc-200 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                                        >
                                            {isRunning ? <Icons.RefreshCw className="w-4 h-4 animate-spin" /> : <Icons.Play className="w-4 h-4" />}
                                            {isRunning ? 'Running...' : 'Run Skill'}
                                        </button>

                                        {skillOutput && (
                                            <div className="flex-1 flex flex-col min-h-0 mt-2">
                                                <label className="block text-zinc-400 text-xs font-bold uppercase tracking-wider mb-2">Output</label>
                                                <div className="flex-1 bg-black/40 border border-white/10 rounded-xl p-3 text-xs font-mono text-zinc-300 overflow-y-auto whitespace-pre-wrap">
                                                    {skillOutput}
                                                </div>
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>

                            <button onClick={() => setActiveSkill(null)} className="absolute top-4 right-4 text-zinc-600 hover:text-white transition-colors">
                                <Icons.X className="w-4 h-4" />
                            </button>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>
        </div>
    );
};

// --- View: Computer Use (Vi Control Mode) ---
// Inspired by v Control UI - Industrial automation aesthetic
type ViControlTab = 'flow' | 'editor' | 'browser' | 'terminal' | 'settings' | 'vi_control';

interface ViNode {
    id: string;
    label: string;
    icon: React.ReactNode;
}

const VI_TACTICAL_NODES: ViNode[] = [
    { id: 'intent', label: 'Intent Analysis', icon: <Icons.Sparkles size={16} /> },
    { id: 'vision', label: 'Vision Scan', icon: <Icons.Eye size={16} /> },
    { id: 'plan', label: 'Automation Plan', icon: <Icons.FileText size={16} /> },
    { id: 'browser', label: 'Browser Navigation', icon: <Icons.Globe size={16} /> },
    { id: 'interaction', label: 'OS Interaction', icon: <Icons.Mouse size={16} /> },
    { id: 'qa', label: 'Verification', icon: <Icons.ShieldAlert size={16} /> },
    { id: 'server', label: 'Server Handshake', icon: <Icons.Server size={16} /> },
    { id: 'completion', label: 'Task Resolved', icon: <Icons.CheckCircle size={16} /> }
];

export const ComputerUseView = () => {
    const { state, dispatch } = useOrchestrator();
    const [activeTab, setActiveTab] = useState<ViControlTab>('flow');
    const [command, setCommand] = useState('');
    const [isExecuting, setIsExecuting] = useState(false);
    const [isInterpreting, setIsInterpreting] = useState(false);
    const [currentStep, setCurrentStep] = useState(0);
    const [output, setOutput] = useState<string[]>([]);
    const [sshConfig, setSshConfig] = useState({ host: '', port: '22', user: 'root' });

    const tabs: { id: ViControlTab; name: string; icon: React.ReactNode; color: string }[] = [
        { id: 'flow', name: 'Flow', icon: <Icons.Target className="w-4 h-4" />, color: 'emerald' },
        { id: 'vi_control', name: 'Vi Control', icon: <Icons.ShieldCheck className="w-4 h-4" />, color: 'emerald' }
    ];

    const handleExecuteCommand = async () => {
        if (!command.trim()) return;

        const userCommand = command;
        setCommand('');
        setIsInterpreting(true);
        setOutput(prev => [...prev, `> ${userCommand}`]);

        const intent = parseUserIntent(userCommand);
        setOutput(prev => [...prev, `[Vi Agent] 📋 Analyzing intent...`]);

        const plan = generateTaskPlan(userCommand);
        const validation = validatePlan(plan);
        if (!validation.valid) {
            setOutput(prev => [...prev, `[Vi Agent] ⚠️ Plan validation failed:`]);
            validation.errors.forEach(err => setOutput(prev => [...prev, `  ❌ ${err}`]));
            setIsInterpreting(false);
            return;
        }

        setIsInterpreting(false);
        setIsExecuting(true);
        setCurrentStep(0);

        const executor = new ViAgentExecutor(plan, {
            onPhaseStart: (phase, idx) => setOutput(prev => [...prev, `\n━━━ Phase ${idx + 1}: ${phase.name} ━━━`]),
            onStepStart: (step, phaseIdx, stepIdx) => {
                setCurrentStep(phaseIdx * 10 + stepIdx);
                setOutput(prev => [...prev, `  ▶ ${step.description}...`]);
            },
            onStepComplete: (step, result) => {
                if (result.success) setOutput(prev => [...prev, `    ✓ ${result.output || 'Success'}`]);
            },
            onStepFailed: (step, error) => setOutput(prev => [...prev, `    ❌ Failed: ${error}`]),
            onComplete: (plan) => {
                const completed = plan.phases.every(p => p.status === 'completed');
                if (completed) setOutput(prev => [...prev, `\n[Vi Agent] ✅ Component execution cycle finished.`]);
            }
        });

        try {
            await executor.execute();
        } catch (err: any) {
            setOutput(prev => [...prev, `[Vi Agent] ❌ Executor error: ${err.message}`]);
        }
        setIsExecuting(false);
    };

    return (
        <motion.div
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            className="flex-1 flex flex-col bg-[#09090b] text-zinc-100 overflow-hidden"
        >
            <header className="h-10 border-b border-zinc-800/60 flex items-center px-4 justify-between bg-[#09090b] z-50">
                <div className="flex items-center gap-6">
                    <div className="flex items-center gap-2 cursor-pointer" onClick={() => dispatch({ type: 'SET_MODE', mode: GlobalMode.Build })}>
                        <Icons.Zap className="w-3.5 h-3.5 text-emerald-500 fill-current" />
                        <span className="text-[11px] font-black uppercase tracking-widest">Vi <span className="text-emerald-500 italic">Control</span></span>
                    </div>
                </div>
                <div className="flex items-center gap-4">
                    <button onClick={() => dispatch({ type: 'SET_MODE', mode: GlobalMode.Build })} className="px-3 py-1 bg-zinc-800 text-zinc-400 rounded-lg text-[10px] font-bold hover:bg-zinc-700 transition-colors flex items-center gap-1.5">
                        <Icons.X className="w-3 h-3" /> Exit
                    </button>
                </div>
            </header>

            <main className="flex-1 flex overflow-hidden">
                <div className="w-60 bg-[#09090b] border-r border-zinc-800 flex flex-col">
                    <div className="h-9 flex items-center px-4 justify-between text-[10px] font-black text-zinc-500 uppercase tracking-widest border-b border-zinc-800/40">
                        <span>Vi Explorer</span>
                    </div>
                    <div className="flex-1 overflow-auto py-2">
                        <div className="px-4 py-3">
                            <div className="text-[9px] font-black text-zinc-600 uppercase tracking-widest mb-2">Manual Control</div>
                            <input
                                value={sshConfig.host}
                                onChange={(e) => setSshConfig(prev => ({ ...prev, host: e.target.value }))}
                                placeholder="Remote Host IP"
                                className="w-full bg-zinc-900 border border-zinc-800 rounded px-2 py-1 text-[10px] text-white focus:outline-none"
                            />
                        </div>
                    </div>
                </div>

                <div className="flex-1 flex flex-col bg-[#0c0c0e]">
                    <div className="h-14 bg-[#09090b] flex items-center px-4 gap-1.5 border-b border-zinc-800/60 overflow-x-auto">
                        {tabs.map((tab) => (
                            <div
                                key={tab.id}
                                onClick={() => setActiveTab(tab.id)}
                                className={`h-9 flex items-center px-4 gap-3 cursor-pointer text-[12px] font-semibold rounded-lg transition-all ${activeTab === tab.id ? 'bg-zinc-800 text-zinc-100 border border-zinc-700' : 'text-zinc-500 hover:bg-zinc-800/50'}`}
                            >
                                <span className={tab.color === 'emerald' ? 'text-emerald-500' : 'text-zinc-400'}>{tab.icon}</span>
                                <span>{tab.name}</span>
                            </div>
                        ))}
                    </div>

                    <div className="flex-1 relative overflow-hidden bg-[#0c0c0e]">
                        <AnimatePresence mode="wait">
                            {activeTab === 'flow' && (
                                <motion.div key="flow" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="h-full w-full p-12 flex flex-col items-center justify-center">
                                    <div className="relative flex flex-col gap-10 w-full max-w-2xl">
                                        {VI_TACTICAL_NODES.map((node, index) => (
                                            <div key={node.id} className="relative flex items-center group">
                                                <div className={`w-12 h-12 rounded-[18px] flex items-center justify-center border ${index === currentStep && isExecuting ? 'border-emerald-400 bg-emerald-400/10' : index < currentStep ? 'bg-emerald-500 text-black' : 'border-zinc-800 opacity-30'}`}>
                                                    {index < currentStep ? <Icons.Check className="w-4 h-4" /> : node.icon}
                                                </div>
                                                <div className="ml-10">
                                                    <h4 className={`text-lg font-black uppercase tracking-tighter ${index === currentStep && isExecuting ? 'text-white' : 'text-zinc-500'}`}>{node.label}</h4>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </motion.div>
                            )}
                            {activeTab === 'vi_control' && (
                                <motion.div key="vi_control" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="h-full w-full">
                                    <ViControlView />
                                </motion.div>
                            )}

                        </AnimatePresence>
                    </div>
                </div>

                <div className="w-80 bg-[#09090b] border-l border-zinc-800 flex flex-col">
                    <div className="p-4 border-b border-zinc-800/40 text-[11px] font-black text-zinc-200 uppercase tracking-widest flex items-center gap-2">
                        <Icons.Sparkles className="w-4 h-4 text-emerald-500" /> Vi Agent
                    </div>
                    <div className="flex-1 overflow-auto p-4 flex flex-col">
                        <div className="flex-1 bg-black/50 rounded-xl border border-zinc-800 p-4 font-mono text-[11px] space-y-1 overflow-y-auto mb-4 custom-scrollbar">
                            {output.map((line, i) => <div key={i} className="text-zinc-400">{line}</div>)}
                        </div>
                        <input
                            value={command}
                            onChange={(e) => setCommand(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && handleExecuteCommand()}
                            placeholder="Input command..."
                            className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500/50"
                        />
                    </div>
                </div>
            </main>
        </motion.div>
    );
};
