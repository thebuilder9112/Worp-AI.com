import React, { useState, useEffect, useCallback } from 'react';
import { 
  X, 
  Mail, 
  Inbox, 
  Send, 
  Star, 
  Trash2, 
  RefreshCw, 
  Search, 
  PenSquare, 
  Paperclip, 
  Sparkles, 
  AlertTriangle, 
  Check, 
  ChevronLeft, 
  ExternalLink,
  ShieldCheck,
  Clock,
  User,
  ArrowRight,
  Filter,
  CheckCircle2,
  FileText
} from 'lucide-react';
import { 
  ParsedEmail, 
  listGmailMessages, 
  getGmailMessageDetails, 
  sendGmailMessage, 
  trashGmailMessage, 
  modifyGmailMessageLabels 
} from '../lib/gmailService';
import { getGmailAccessToken, signInWithGoogle, auth, setGmailAccessToken } from '../lib/firebase';
import { AttachedItem, createTextSnippetItem } from '../lib/attachmentUtils';
import { toast } from 'sonner';

interface GmailModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAttachEmailToPrompt?: (item: AttachedItem) => void;
  isDarkMode: boolean;
}

type MailFolder = 'inbox' | 'unread' | 'starred' | 'sent' | 'drafts' | 'trash';

export const GmailModal: React.FC<GmailModalProps> = ({
  isOpen,
  onClose,
  onAttachEmailToPrompt,
  isDarkMode
}) => {
  const [token, setToken] = useState<string | null>(getGmailAccessToken());
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [currentFolder, setCurrentFolder] = useState<MailFolder>('inbox');
  const [searchQuery, setSearchQuery] = useState('');
  const [emails, setEmails] = useState<ParsedEmail[]>([]);
  const [selectedEmail, setSelectedEmail] = useState<ParsedEmail | null>(null);
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Compose State
  const [isComposing, setIsComposing] = useState(false);
  const [composeTo, setComposeTo] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [aiDraftPrompt, setAiDraftPrompt] = useState('');
  const [isGeneratingAiDraft, setIsGeneratingAiDraft] = useState(false);

  // MANDATORY Confirmation Dialogs for Mutations
  const [sendConfirmation, setSendConfirmation] = useState<{
    isOpen: boolean;
    to: string;
    subject: string;
  } | null>(null);

  const [deleteConfirmation, setDeleteConfirmation] = useState<{
    isOpen: boolean;
    emailId: string;
    subject: string;
  } | null>(null);

  const [authError, setAuthError] = useState<string | null>(null);

  // Sync token state on open
  useEffect(() => {
    if (isOpen) {
      setToken(getGmailAccessToken());
      setAuthError(null);
    }
  }, [isOpen]);

  const loadEmails = useCallback(async (customQuery?: string) => {
    const currentToken = getGmailAccessToken();
    if (!currentToken) return;

    setIsLoadingList(true);
    try {
      let query = customQuery !== undefined ? customQuery : searchQuery;
      if (currentFolder === 'unread') {
        query = query ? `${query} is:unread` : 'is:unread';
      } else if (currentFolder === 'starred') {
        query = query ? `${query} is:starred` : 'is:starred';
      } else if (currentFolder === 'sent') {
        query = query ? `${query} in:sent` : 'in:sent';
      } else if (currentFolder === 'drafts') {
        query = query ? `${query} in:drafts` : 'in:drafts';
      } else if (currentFolder === 'trash') {
        query = query ? `${query} in:trash` : 'in:trash';
      } else if (currentFolder === 'inbox') {
        query = query ? `${query} in:inbox` : 'in:inbox';
      }

      const res = await listGmailMessages(currentToken, {
        maxResults: 20,
        q: query.trim() || undefined
      });
      setEmails(res.messages);
    } catch (err: any) {
      console.error("Failed to load Gmail messages:", err);
      if (err?.message?.includes('401') || err?.message?.includes('Invalid Credentials')) {
        toast.error("Gmail session expired. Please reconnect your Google account.");
        setGmailAccessToken(null);
        setToken(null);
      } else {
        toast.error("Failed to fetch emails: " + (err?.message || "Check network"));
      }
    } finally {
      setIsLoadingList(false);
      setIsRefreshing(false);
    }
  }, [currentFolder, searchQuery]);

  useEffect(() => {
    if (isOpen && token) {
      loadEmails();
    }
  }, [isOpen, token, currentFolder, loadEmails]);

  // Handle Google Sign In
  const handleConnectGmail = async () => {
    setIsAuthenticating(true);
    setAuthError(null);
    try {
      const user = await signInWithGoogle();
      const newToken = getGmailAccessToken();
      if (newToken) {
        setToken(newToken);
        toast.success(`Connected to Gmail as ${user.email}`);
      } else {
        const msg = "Could not obtain Gmail access token. Please ensure popup was approved.";
        setAuthError(msg);
        toast.error(msg);
      }
    } catch (err: any) {
      const msg = err?.message || "Failed to sign in with Google";
      setAuthError(msg);
      toast.error(msg);
    } finally {
      setIsAuthenticating(false);
    }
  };

  // Toggle Star
  const handleToggleStar = async (email: ParsedEmail, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!token) return;
    const newStarred = !email.isStarred;
    try {
      setEmails(prev => prev.map(m => m.id === email.id ? { ...m, isStarred: newStarred } : m));
      if (selectedEmail && selectedEmail.id === email.id) {
        setSelectedEmail(prev => prev ? { ...prev, isStarred: newStarred } : null);
      }
      if (newStarred) {
        await modifyGmailMessageLabels(token, email.id, ['STARRED'], []);
        toast.success("Starred email");
      } else {
        await modifyGmailMessageLabels(token, email.id, [], ['STARRED']);
        toast.info("Unstarred email");
      }
    } catch (err) {
      toast.error("Failed to update star");
    }
  };

  // Toggle Read / Unread
  const handleToggleRead = async (email: ParsedEmail, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!token) return;
    const newUnread = !email.isUnread;
    try {
      setEmails(prev => prev.map(m => m.id === email.id ? { ...m, isUnread: newUnread } : m));
      if (selectedEmail && selectedEmail.id === email.id) {
        setSelectedEmail(prev => prev ? { ...prev, isUnread: newUnread } : null);
      }
      if (newUnread) {
        await modifyGmailMessageLabels(token, email.id, ['UNREAD'], []);
        toast.info("Marked as unread");
      } else {
        await modifyGmailMessageLabels(token, email.id, [], ['UNREAD']);
        toast.info("Marked as read");
      }
    } catch (err) {
      toast.error("Failed to update status");
    }
  };

  // Prompt Confirmation before Trashing
  const requestDeleteEmail = (email: ParsedEmail, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setDeleteConfirmation({
      isOpen: true,
      emailId: email.id,
      subject: email.subject
    });
  };

  // Execute Trashing after Confirmation
  const confirmDeleteEmail = async () => {
    if (!deleteConfirmation || !token) return;
    const { emailId } = deleteConfirmation;
    try {
      await trashGmailMessage(token, emailId);
      setEmails(prev => prev.filter(m => m.id !== emailId));
      if (selectedEmail && selectedEmail.id === emailId) {
        setSelectedEmail(null);
      }
      toast.success("Email moved to trash");
    } catch (err: any) {
      toast.error("Failed to trash email: " + (err?.message || "Error"));
    } finally {
      setDeleteConfirmation(null);
    }
  };

  // Attach Email content to Prompt Box
  const handleAttachToPrompt = (email: ParsedEmail) => {
    const snippet = `[REFERENCED EMAIL CONVERSATION]\nFrom: ${email.from}\nTo: ${email.to}\nDate: ${email.date}\nSubject: ${email.subject}\n\n=== EMAIL CONTENT ===\n${email.bodyText}\n=== END OF EMAIL ===`;
    const safeTitle = email.subject.replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 30) || 'email_context';
    const item = createTextSnippetItem(`${safeTitle}.eml`, snippet, 'txt');
    if (onAttachEmailToPrompt) {
      onAttachEmailToPrompt(item);
      toast.success(`Attached "${email.subject}" to prompt box!`);
      onClose();
    }
  };

  // Open Reply in Compose
  const handleReplyEmail = (email: ParsedEmail) => {
    setComposeTo(email.from);
    setComposeSubject(email.subject.startsWith('Re:') ? email.subject : `Re: ${email.subject}`);
    setComposeBody(`\n\n--- On ${email.date}, ${email.from} wrote: ---\n> ${email.snippet}`);
    setIsComposing(true);
  };

  // Trigger Send Confirmation Modal
  const requestSendEmail = (e: React.FormEvent) => {
    e.preventDefault();
    if (!composeTo.trim()) {
      toast.error("Please enter a recipient email address");
      return;
    }
    if (!composeSubject.trim()) {
      toast.error("Please enter an email subject");
      return;
    }
    // Open explicit confirmation dialog
    setSendConfirmation({
      isOpen: true,
      to: composeTo.trim(),
      subject: composeSubject.trim()
    });
  };

  // Execute Sending after explicit User Confirmation
  const confirmSendEmail = async () => {
    if (!sendConfirmation || !token) return;
    setIsSending(true);
    try {
      await sendGmailMessage(token, composeTo.trim(), composeSubject.trim(), composeBody);
      toast.success("Email sent successfully via Gmail!");
      setIsComposing(false);
      setComposeTo('');
      setComposeSubject('');
      setComposeBody('');
      setSendConfirmation(null);
      // Refresh list
      loadEmails();
    } catch (err: any) {
      toast.error("Failed to send email: " + (err?.message || "Check permissions"));
    } finally {
      setIsSending(false);
    }
  };

  // AI Polish / Draft Assist
  const handleGenerateAiDraft = async () => {
    if (!aiDraftPrompt.trim()) {
      toast.error("Please provide brief instructions for the AI draft");
      return;
    }
    setIsGeneratingAiDraft(true);
    try {
      const response = await fetch('/api/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [{
            role: 'user',
            content: `You are an executive email assistant. Draft a crisp, professional email based on this instruction: "${aiDraftPrompt}". Return only the suggested email body without conversational preamble.`
          }],
          chatMode: 'standard'
        })
      });

      if (!response.ok) {
        throw new Error("AI service temporarily unavailable");
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();
      let generatedText = '';

      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunk = decoder.decode(value);
          const lines = chunk.split('\n\n');
          for (const line of lines) {
            if (line.startsWith('data:')) {
              const data = line.replace('data:', '').trim();
              if (data === '[DONE]') break;
              try {
                const parsed = JSON.parse(data);
                if (parsed.text) generatedText += parsed.text;
              } catch {}
            }
          }
        }
      }

      if (generatedText) {
        setComposeBody(prev => prev ? `${prev}\n\n${generatedText}` : generatedText);
        toast.success("AI draft inserted into email body!");
        setAiDraftPrompt('');
      }
    } catch (err: any) {
      toast.error("AI drafting failed: " + err?.message);
    } finally {
      setIsGeneratingAiDraft(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      <div 
        className={`w-full max-w-5xl rounded-2xl border shadow-2xl flex flex-col overflow-hidden h-[90vh] transition-all ${
          isDarkMode ? 'bg-[#0e0e11] border-zinc-800 text-zinc-100' : 'bg-white border-zinc-200 text-zinc-900'
        }`}
      >
        {/* Header */}
        <div className={`px-5 py-3.5 border-b flex items-center justify-between shrink-0 ${
          isDarkMode ? 'border-zinc-800 bg-zinc-950/60' : 'border-zinc-200 bg-zinc-50'
        }`}>
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-red-500/15 text-red-500 border border-red-500/30 shadow-xs">
              <Mail className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold">Gmail Workspace Console</h2>
                {token && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                    <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                    <span>Connected</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-zinc-500">
                Read, search, draft, and send emails with Worp AI intelligence
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {token && (
              <button
                type="button"
                onClick={() => setIsComposing(true)}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-xl bg-theme-accent text-zinc-950 hover:brightness-110 shadow-sm transition-all flex items-center gap-1.5"
              >
                <PenSquare className="w-3.5 h-3.5" />
                <span>Compose</span>
              </button>
            )}
            <button 
              onClick={onClose}
              className={`p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 transition-colors ${
                isDarkMode ? 'hover:bg-zinc-800' : 'hover:bg-zinc-200'
              }`}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content Area */}
        {!token ? (
          /* Auth State Card */
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
            <div className="max-w-md w-full p-8 rounded-2xl border bg-zinc-900/40 border-zinc-800/80 shadow-xl space-y-5">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-red-500/10 border border-red-500/30 flex items-center justify-center text-red-500">
                <Mail className="w-8 h-8" />
              </div>

              <div>
                <h3 className="text-lg font-bold text-zinc-100">Connect Google Account</h3>
                <p className="text-xs text-zinc-400 mt-2 leading-relaxed">
                  Review and grant permission to enable Gmail integration for Worp AI. Once connected with your permission, you can view your inbox, draft emails, search past correspondence, and send replies directly from the app.
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-zinc-950/80 border border-zinc-800/70 text-left space-y-2 text-xs font-mono text-zinc-300">
                <div className="flex items-center gap-2 text-theme-accent font-bold">
                  <ShieldCheck className="w-4 h-4" />
                  <span>Authorized Capabilities:</span>
                </div>
                <ul className="list-disc list-inside space-y-1 text-zinc-400 text-[11px]">
                  <li>Read and browse your email messages</li>
                  <li>Draft and send emails (with explicit confirmation)</li>
                  <li>Organize, star, and manage labels</li>
                </ul>
              </div>

              {/* Auth error banner */}
              {authError && (
                <div className="p-3.5 rounded-xl bg-red-950/60 border border-red-800/60 text-red-200 text-xs text-left space-y-2 animate-in fade-in">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                    <p className="font-medium text-red-100">{authError}</p>
                  </div>
                  {authError.toLowerCase().includes('domain') && (
                    <div className="pt-2 border-t border-red-900/50 space-y-2 text-[11px] text-zinc-300">
                      <p>
                        Add this domain to <strong>Firebase Console &rarr; Authentication &rarr; Settings &rarr; Authorized Domains</strong>:
                      </p>
                      <div className="p-2 bg-black/50 rounded-lg border border-red-900/40 font-mono text-[10px] text-zinc-200 flex items-center justify-between gap-2">
                        <span className="truncate">{typeof window !== 'undefined' ? window.location.hostname : ''}</span>
                        <button
                          type="button"
                          onClick={() => {
                            if (typeof window !== 'undefined') {
                              navigator.clipboard.writeText(window.location.hostname);
                              toast.success('Domain copied to clipboard!');
                            }
                          }}
                          className="px-2 py-0.5 bg-red-900/80 hover:bg-red-800 text-white rounded font-sans text-[10px]"
                        >
                          Copy Domain
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Official Google Sign-in Button */}
              <button 
                type="button"
                onClick={handleConnectGmail}
                disabled={isAuthenticating}
                className="w-full flex items-center justify-center gap-3 px-4 py-3 rounded-xl bg-white hover:bg-zinc-100 text-zinc-900 font-medium text-sm transition-all shadow-md active:scale-98 disabled:opacity-50"
              >
                <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" className="w-5 h-5 shrink-0">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"></path>
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"></path>
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"></path>
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"></path>
                  <path fill="none" d="M0 0h48v48H0z"></path>
                </svg>
                <span>{isAuthenticating ? 'Connecting to Gmail...' : 'Sign in with Google to Connect Gmail'}</span>
              </button>
            </div>
          </div>
        ) : (
          /* Main Email Dashboard */
          <div className="flex-1 flex overflow-hidden">
            {/* Sidebar Folder Navigation */}
            <div className={`w-48 sm:w-56 border-r flex flex-col p-3 gap-1 shrink-0 ${
              isDarkMode ? 'border-zinc-800/80 bg-zinc-950/40' : 'border-zinc-200 bg-zinc-50'
            }`}>
              <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 px-3 py-1 font-bold">
                Mailboxes
              </span>

              <button
                type="button"
                onClick={() => { setCurrentFolder('inbox'); setSelectedEmail(null); }}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold transition-all ${
                  currentFolder === 'inbox'
                    ? 'bg-theme-accent text-zinc-950 font-bold shadow-xs'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/60'
                }`}
              >
                <Inbox className="w-4 h-4" />
                <span>Inbox</span>
              </button>

              <button
                type="button"
                onClick={() => { setCurrentFolder('unread'); setSelectedEmail(null); }}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold transition-all ${
                  currentFolder === 'unread'
                    ? 'bg-theme-accent text-zinc-950 font-bold shadow-xs'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/60'
                }`}
              >
                <Mail className="w-4 h-4" />
                <span>Unread</span>
              </button>

              <button
                type="button"
                onClick={() => { setCurrentFolder('starred'); setSelectedEmail(null); }}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold transition-all ${
                  currentFolder === 'starred'
                    ? 'bg-theme-accent text-zinc-950 font-bold shadow-xs'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/60'
                }`}
              >
                <Star className="w-4 h-4" />
                <span>Starred</span>
              </button>

              <button
                type="button"
                onClick={() => { setCurrentFolder('sent'); setSelectedEmail(null); }}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold transition-all ${
                  currentFolder === 'sent'
                    ? 'bg-theme-accent text-zinc-950 font-bold shadow-xs'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/60'
                }`}
              >
                <Send className="w-4 h-4" />
                <span>Sent</span>
              </button>

              <button
                type="button"
                onClick={() => { setCurrentFolder('trash'); setSelectedEmail(null); }}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold transition-all ${
                  currentFolder === 'trash'
                    ? 'bg-theme-accent text-zinc-950 font-bold shadow-xs'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/60'
                }`}
              >
                <Trash2 className="w-4 h-4" />
                <span>Trash</span>
              </button>

              <div className="mt-auto pt-3 border-t border-zinc-800/60">
                <button
                  type="button"
                  onClick={() => {
                    setGmailAccessToken(null);
                    setToken(null);
                    toast.info("Disconnected from Gmail");
                  }}
                  className="w-full text-left px-3 py-1.5 text-[11px] text-zinc-500 hover:text-red-400 transition-colors"
                >
                  Disconnect Account
                </button>
              </div>
            </div>

            {/* Email List or View Pane */}
            <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
              {/* Search & Actions Bar */}
              <div className={`p-3 border-b flex items-center justify-between gap-3 ${
                isDarkMode ? 'border-zinc-800/80 bg-zinc-900/30' : 'border-zinc-200 bg-zinc-50/50'
              }`}>
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') loadEmails();
                    }}
                    placeholder="Search Gmail (e.g. from:github, subject:invoice)..."
                    className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-theme-accent"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsRefreshing(true);
                      loadEmails();
                    }}
                    disabled={isLoadingList}
                    className="p-2 rounded-xl text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/60 transition-all"
                    title="Refresh emails"
                  >
                    <RefreshCw className={`w-4 h-4 ${isRefreshing || isLoadingList ? 'animate-spin text-theme-accent' : ''}`} />
                  </button>
                </div>
              </div>

              {/* View Split / Reader */}
              {selectedEmail ? (
                /* Detail View */
                <div className="flex-1 flex flex-col overflow-y-auto p-5 space-y-4 custom-scrollbar">
                  <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                    <button
                      type="button"
                      onClick={() => setSelectedEmail(null)}
                      className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400 hover:text-zinc-200 transition-colors"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      <span>Back to List</span>
                    </button>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleAttachToPrompt(selectedEmail)}
                        className="px-3 py-1.5 text-xs font-semibold rounded-xl bg-theme-accent/20 text-theme-accent border border-theme-accent/30 hover:bg-theme-accent/30 transition-all flex items-center gap-1.5 shadow-xs"
                        title="Bring email content into Worp AI chat prompt"
                      >
                        <Paperclip className="w-3.5 h-3.5" />
                        <span>Attach to Prompt Box</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleReplyEmail(selectedEmail)}
                        className="px-3 py-1.5 text-xs font-semibold rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition-all flex items-center gap-1.5"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Reply</span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => handleToggleStar(selectedEmail, e)}
                        className="p-2 rounded-xl hover:bg-zinc-800 text-zinc-400 hover:text-amber-400 transition-colors"
                        title="Star email"
                      >
                        <Star className={`w-4 h-4 ${selectedEmail.isStarred ? 'fill-amber-400 text-amber-400' : ''}`} />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => requestDeleteEmail(selectedEmail, e)}
                        className="p-2 rounded-xl hover:bg-zinc-800 text-zinc-400 hover:text-red-400 transition-colors"
                        title="Move to Trash"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Email Header Info */}
                  <div className="space-y-2">
                    <h1 className="text-lg font-bold text-zinc-100">{selectedEmail.subject}</h1>
                    <div className="flex flex-wrap items-center justify-between text-xs text-zinc-400 gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-zinc-200">{selectedEmail.from}</span>
                        {selectedEmail.to && <span>to {selectedEmail.to}</span>}
                      </div>
                      <span className="font-mono text-[11px] text-zinc-500">{selectedEmail.date}</span>
                    </div>
                  </div>

                  {/* Email Body */}
                  <div className="pt-3 border-t border-zinc-800/60 leading-relaxed text-sm">
                    {selectedEmail.bodyHtml ? (
                      <div 
                        className="prose prose-invert max-w-none text-zinc-200"
                        dangerouslySetInnerHTML={{ __html: selectedEmail.bodyHtml }}
                      />
                    ) : (
                      <pre className="whitespace-pre-wrap font-sans text-zinc-300 leading-relaxed">
                        {selectedEmail.bodyText}
                      </pre>
                    )}
                  </div>
                </div>
              ) : (
                /* Email List */
                <div className="flex-1 overflow-y-auto divide-y divide-zinc-800/40 custom-scrollbar">
                  {isLoadingList ? (
                    <div className="py-20 flex flex-col items-center justify-center gap-3 text-zinc-500">
                      <RefreshCw className="w-6 h-6 animate-spin text-theme-accent" />
                      <span className="text-xs font-mono">Fetching messages from Gmail...</span>
                    </div>
                  ) : emails.length === 0 ? (
                    <div className="py-24 text-center space-y-2">
                      <Mail className="w-10 h-10 mx-auto text-zinc-600" />
                      <h4 className="text-sm font-semibold text-zinc-400">No emails found</h4>
                      <p className="text-xs text-zinc-600">Your mailbox folder is empty or query returned no matches.</p>
                    </div>
                  ) : (
                    emails.map((email) => (
                      <div
                        key={email.id}
                        onClick={() => setSelectedEmail(email)}
                        className={`p-3.5 sm:px-4 flex items-start gap-3 cursor-pointer transition-all ${
                          email.isUnread 
                            ? isDarkMode ? 'bg-zinc-900/70 font-semibold' : 'bg-zinc-100/70 font-semibold' 
                            : isDarkMode ? 'hover:bg-zinc-900/40' : 'hover:bg-zinc-50'
                        }`}
                      >
                        {/* Star Button */}
                        <button
                          type="button"
                          onClick={(e) => handleToggleStar(email, e)}
                          className="mt-0.5 text-zinc-500 hover:text-amber-400 transition-colors shrink-0"
                        >
                          <Star className={`w-4 h-4 ${email.isStarred ? 'fill-amber-400 text-amber-400' : ''}`} />
                        </button>

                        {/* From & Subject Preview */}
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className={`text-xs truncate ${email.isUnread ? 'text-zinc-100 font-bold' : 'text-zinc-300 font-medium'}`}>
                              {email.from}
                            </span>
                            <span className="text-[10px] font-mono text-zinc-500 shrink-0">
                              {email.date}
                            </span>
                          </div>

                          <div className="text-xs font-medium text-zinc-200 truncate">
                            {email.subject}
                          </div>

                          <p className="text-[11px] text-zinc-500 truncate font-normal">
                            {email.snippet}
                          </p>
                        </div>

                        {/* Quick Action Badges */}
                        <div className="flex items-center gap-1.5 shrink-0 ml-2">
                          {email.isUnread && (
                            <span className="w-2 h-2 rounded-full bg-theme-accent" title="Unread" />
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleAttachToPrompt(email);
                            }}
                            className="p-1 rounded-md text-zinc-500 hover:text-theme-accent hover:bg-zinc-800 transition-colors"
                            title="Attach to Prompt Box"
                          >
                            <Paperclip className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => requestDeleteEmail(email, e)}
                            className="p-1 rounded-md text-zinc-500 hover:text-red-400 hover:bg-zinc-800 transition-colors"
                            title="Move to Trash"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Compose Email Modal */}
        {isComposing && (
          <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in">
            <div className={`w-full max-w-2xl rounded-2xl border shadow-2xl flex flex-col overflow-hidden max-h-[90vh] ${
              isDarkMode ? 'bg-[#121216] border-zinc-800 text-zinc-100' : 'bg-white border-zinc-200 text-zinc-900'
            }`}>
              {/* Header */}
              <div className="px-5 py-3 border-b flex items-center justify-between border-zinc-800 bg-zinc-950/60">
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <PenSquare className="w-4 h-4 text-theme-accent" />
                  <span>Compose Email via Gmail</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setIsComposing(false)}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Compose Form */}
              <form onSubmit={requestSendEmail} className="p-5 space-y-3 overflow-y-auto custom-scrollbar flex-1">
                <div>
                  <label className="text-[11px] font-mono text-zinc-400 uppercase tracking-wider block mb-1">
                    To Recipient:
                  </label>
                  <input
                    type="email"
                    required
                    value={composeTo}
                    onChange={(e) => setComposeTo(e.target.value)}
                    placeholder="colleague@example.com"
                    className="w-full px-3 py-2 text-xs rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-200 focus:outline-none focus:border-theme-accent"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-mono text-zinc-400 uppercase tracking-wider block mb-1">
                    Subject:
                  </label>
                  <input
                    type="text"
                    required
                    value={composeSubject}
                    onChange={(e) => setComposeSubject(e.target.value)}
                    placeholder="Project review update / Discussion notes"
                    className="w-full px-3 py-2 text-xs rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-200 focus:outline-none focus:border-theme-accent"
                  />
                </div>

                {/* AI Polish Assistant */}
                <div className="p-3 rounded-xl bg-theme-accent/5 border border-theme-accent/20 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-theme-accent">
                    <span className="flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                      <span>AI Draft Generator</span>
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={aiDraftPrompt}
                      onChange={(e) => setAiDraftPrompt(e.target.value)}
                      placeholder="e.g. Write a friendly follow-up regarding the deliverables..."
                      className="flex-1 px-3 py-1.5 text-xs rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-200 focus:outline-none focus:border-theme-accent"
                    />
                    <button
                      type="button"
                      disabled={isGeneratingAiDraft}
                      onClick={handleGenerateAiDraft}
                      className="px-3 py-1.5 text-xs font-bold rounded-lg bg-theme-accent text-zinc-950 hover:brightness-110 disabled:opacity-50 transition-all flex items-center gap-1"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>{isGeneratingAiDraft ? 'Drafting...' : 'Generate'}</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-mono text-zinc-400 uppercase tracking-wider block mb-1">
                    Email Body:
                  </label>
                  <textarea
                    rows={8}
                    required
                    value={composeBody}
                    onChange={(e) => setComposeBody(e.target.value)}
                    placeholder="Type your message here..."
                    className="w-full p-3 text-xs rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-200 focus:outline-none focus:border-theme-accent resize-none custom-scrollbar"
                  />
                </div>

                <div className="pt-2 flex items-center justify-between">
                  <span className="text-[11px] text-zinc-500 font-mono">
                    * Sending requires explicit confirmation
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setIsComposing(false)}
                      className="px-4 py-2 text-xs font-medium rounded-xl text-zinc-400 hover:text-zinc-200"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2 text-xs font-bold rounded-xl bg-theme-accent text-zinc-950 hover:brightness-110 shadow-md transition-all flex items-center gap-1.5"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Review & Send</span>
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MANDATORY USER CONFIRMATION DIALOG: SEND EMAIL */}
        {sendConfirmation && (
          <div className="fixed inset-0 z-70 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in">
            <div className="max-w-md w-full rounded-2xl border border-zinc-700 bg-zinc-950 p-6 shadow-2xl space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-zinc-100">Confirm Sending Email</h4>
                  <p className="text-xs text-zinc-400">Action cannot be reversed once sent.</p>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800 text-xs space-y-1.5 font-mono text-zinc-300">
                <div>
                  <span className="text-zinc-500">To:</span> {sendConfirmation.to}
                </div>
                <div>
                  <span className="text-zinc-500">Subject:</span> {sendConfirmation.subject}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSendConfirmation(null)}
                  className="px-4 py-2 text-xs font-medium rounded-xl text-zinc-400 hover:text-zinc-200"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSending}
                  onClick={confirmSendEmail}
                  className="px-5 py-2 text-xs font-bold rounded-xl bg-theme-accent text-zinc-950 hover:brightness-110 shadow-md transition-all flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isSending ? 'Sending...' : 'Confirm & Send Email'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MANDATORY USER CONFIRMATION DIALOG: DELETE / TRASH EMAIL */}
        {deleteConfirmation && (
          <div className="fixed inset-0 z-70 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md animate-in fade-in">
            <div className="max-w-md w-full rounded-2xl border border-red-500/30 bg-zinc-950 p-6 shadow-2xl space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-500">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-zinc-100">Move Email to Trash?</h4>
                  <p className="text-xs text-zinc-400">This email will be removed from your inbox.</p>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-mono text-zinc-300 truncate">
                <span className="text-zinc-500">Subject:</span> "{deleteConfirmation.subject}"
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDeleteConfirmation(null)}
                  className="px-4 py-2 text-xs font-medium rounded-xl text-zinc-400 hover:text-zinc-200"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmDeleteEmail}
                  className="px-5 py-2 text-xs font-bold rounded-xl bg-red-600 text-white hover:bg-red-500 shadow-md transition-all flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Confirm Delete</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
