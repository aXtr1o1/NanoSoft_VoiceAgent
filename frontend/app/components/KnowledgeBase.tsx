import { useCallback, useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";

type KnowledgeBaseListItem = {
  id: string;
  name: string;
  elevenlabs_kb_id: string;
  type: string;
  created_at: string;
  kb_metadata?: {
    text?: string;
    url?: string;
    filename?: string;
  };
};

type KnowledgeBaseProps = {
  userId?: string;
  backendUrl?: string;
};

function DotsIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
      <circle cx="3" cy="8" r="1.5" fill="currentColor" />
      <circle cx="8" cy="8" r="1.5" fill="currentColor" />
      <circle cx="13" cy="8" r="1.5" fill="currentColor" />
    </svg>
  );
}

function ListLinkIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

function ListTextIcon() {
  return (
    <span style={{ fontSize: 16, fontWeight: 500, opacity: 0.8, color: "var(--fg)", width: 18, textAlign: "center", display: "inline-block" }}>
      T
    </span>
  );
}

function ListFileIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="16" y1="13" x2="8" y2="13" />
      <line x1="16" y1="17" x2="8" y2="17" />
    </svg>
  );
}

function ListLinkIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

function ListTextIcon() {
  return (
    <span style={{ fontSize: 16, fontWeight: 500, opacity: 0.8, color: "var(--fg)", width: 18, textAlign: "center", display: "inline-block" }}>
      T
    </span>
  );
}

function ListFileIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="16" y1="13" x2="8" y2="13" />
      <line x1="16" y1="17" x2="8" y2="17" />
    </svg>
  );
}

function ConfirmationModal({
  title,
  message,
  onConfirm,
  onCancel,
}: {
  title: string;
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      onClick={onCancel}
      style={{
        position: "fixed", inset: 0,
        background: "rgba(0,0,0,0.72)",
        display: "flex", alignItems: "center", justifyContent: "center",
        zIndex: 2000, padding: 20,
        backdropFilter: "blur(4px)",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "var(--bg)",
          borderRadius: 14,
          border: "1px solid var(--border)",
          width: "100%", maxWidth: 360,
          padding: 24,
          textAlign: "center",
          boxShadow: "0 10px 40px rgba(0,0,0,0.4)",
        }}
      >
        <h3 style={{ margin: "0 0 12px 0", fontSize: 18, fontWeight: 700, color: "var(--fg)" }}>{title}</h3>
        <p style={{ margin: "0 0 24px 0", fontSize: 13, color: "var(--muted-2)", lineHeight: 1.6 }}>{message}</p>
        <div style={{ display: "flex", gap: 10 }}>
          <button
            onClick={onCancel}
            style={{
              flex: 1, padding: "10px", borderRadius: 8,
              border: "1px solid var(--border)", background: "var(--surface)",
              color: "var(--fg)", cursor: "pointer", fontWeight: 600, fontSize: 13
            }}
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            style={{
              flex: 1, padding: "10px", borderRadius: 8,
              border: "none", background: "#ff4d4d",
              color: "white", cursor: "pointer", fontWeight: 600, fontSize: 13
            }}
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}

function RenameModal({
  currentName,
  onConfirm,
  onCancel,
}: {
  currentName: string;
  onConfirm: (newName: string) => void;
  onCancel: () => void;
}) {
  const [newName, setNewName] = useState(currentName);
  return (
    <div
      onClick={onCancel}
      style={{
        position: "fixed", inset: 0,
        background: "rgba(0,0,0,0.72)",
        display: "flex", alignItems: "center", justifyContent: "center",
        zIndex: 2000, padding: 20,
        backdropFilter: "blur(4px)",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "var(--bg)",
          borderRadius: 14,
          border: "1px solid var(--border)",
          width: "100%", maxWidth: 360,
          padding: 24,
          boxShadow: "0 10px 40px rgba(0,0,0,0.4)",
        }}
      >
        <h3 style={{ margin: "0 0 12px 0", fontSize: 18, fontWeight: 700, color: "var(--fg)", textAlign: "center" }}>Rename Document</h3>
        <div style={{ marginBottom: 20 }}>
          <input
            type="text"
            autoFocus
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && onConfirm(newName)}
            style={{
              width: "100%", padding: 12, borderRadius: 8, border: "1px solid var(--border)",
              background: "var(--surface)", color: "var(--fg)", outline: "none", fontSize: 14
            }}
          />
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <button
            onClick={onCancel}
            style={{
              flex: 1, padding: "10px", borderRadius: 8,
              border: "1px solid var(--border)", background: "var(--surface)",
              color: "var(--fg)", cursor: "pointer", fontWeight: 600, fontSize: 13
            }}
          >
            Cancel
          </button>
          <button
            onClick={() => onConfirm(newName)}
            style={{
              flex: 1, padding: "10px", borderRadius: 8,
              border: "none", background: "var(--fg)",
              color: "var(--bg)", cursor: "pointer", fontWeight: 600, fontSize: 13
            }}
          >
            Rename
          </button>
        </div>
      </div>
    </div>
  );
}

function KBMetaPreview({ meta }: { meta?: { text?: string; url?: string; filename?: string } }) {
  if (!meta) {
    return (
      <div style={{ fontSize: 13, lineHeight: 1.55, color: "var(--muted-2)" }}>
        No content preview available for this document.
      </div>
    );
  }
  return (
    <>
      {meta.text ? (
        <div style={{ fontSize: 13, lineHeight: 1.6, color: "var(--fg)", whiteSpace: "pre-wrap" }}>
          {meta.text}
        </div>
      ) : null}
      {meta.url ? (
        <a
          href={meta.url}
          target="_blank"
          rel="noopener noreferrer"
          style={{ fontSize: 13, color: "var(--fg)", wordBreak: "break-all" }}
        >
          {meta.url}
        </a>
      ) : null}
      {meta.filename ? (
        <div style={{ fontSize: 13, color: "var(--fg)", fontWeight: 600 }}>
          📄 {meta.filename}
        </div>
      ) : null}
    </>
  );
}

export default function KnowledgeBase({ userId: userIdProp = "", backendUrl: backendUrlProp = "" }: KnowledgeBaseProps) {
  const [isAddFilesOpen, setIsAddFilesOpen] = useState(false);
  const [isCreateTextOpen, setIsCreateTextOpen] = useState(false);
  const [textName, setTextName] = useState("");
  const [textContent, setTextContent] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [urlName, setUrlName] = useState("");
  const [urlAddress, setUrlAddress] = useState("");
  const [isAddUrlOpen, setIsAddUrlOpen] = useState(false);
  const [isCreatingText, setIsCreatingText] = useState(false);
  const [isAddingFile, setIsAddingFile] = useState(false);
  const [isAddingUrl, setIsAddingUrl] = useState(false);
  const [knowledgeBases, setKnowledgeBases] = useState<KnowledgeBaseListItem[]>([]);
  const [isKnowledgeBasesLoading, setIsKnowledgeBasesLoading] = useState(false);
  const [confirmAction, setConfirmAction] = useState<"text" | "file" | "url" | null>(null);
  const [activeKnowledgeBase, setActiveKnowledgeBase] = useState<KnowledgeBaseListItem | null>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [renameId, setRenameId] = useState<string | null>(null);
  const [showTextValidation, setShowTextValidation] = useState(false);
  const [showUrlValidation, setShowUrlValidation] = useState(false);
  const [showFileValidation, setShowFileValidation] = useState(false);
  const [saveButtonRef, setSaveButtonRef] = useState<HTMLButtonElement | null>(null);

  const BACKEND_URL = backendUrlProp || process.env.NEXT_PUBLIC_BACKEND_URL || "";

  // Lock background scroll when any modal is open
  useEffect(() => {
    const isAnyModalOpen = isAddFilesOpen || isCreateTextOpen || isAddUrlOpen || !!activeKnowledgeBase;

    if (isAnyModalOpen) {
      if (document.body.style.position !== 'fixed') {
        const scrollY = window.scrollY;
        document.body.style.position = 'fixed';
        document.body.style.top = `-${scrollY}px`;
        document.body.style.width = '100%';
        document.body.style.overflow = 'hidden';
      }
    } else {
      const scrollY = document.body.style.top;
      document.body.style.position = '';
      document.body.style.top = '';
      document.body.style.width = '';
      document.body.style.overflow = '';
      if (scrollY) {
        window.scrollTo(0, parseInt(scrollY, 10) * -1);
      }
    }
  }, [isAddFilesOpen, isCreateTextOpen, isAddUrlOpen]);

  const getUserId = useCallback(() => {
    if (userIdProp) return userIdProp;
    if (typeof window === "undefined") return "";
    return new URL(window.location.href).searchParams.get("user_id") || "";
  }, [userIdProp]);

  const fetchKnowledgeBases = useCallback(async () => {
    const userId = getUserId();
    if (!BACKEND_URL || !userId) {
      setKnowledgeBases([]);
      return;
    }

    setIsKnowledgeBasesLoading(true);
    try {
      const response = await fetch(`${BACKEND_URL}/knowledge-bases?user_id=${encodeURIComponent(userId)}`, {
        headers: {
          "user-id": userId,
          "ngrok-skip-browser-warning": "true",
        },
      });

      if (!response.ok) {
        throw new Error("Failed to fetch knowledge bases");
      }

      const data = await response.json();
      if (Array.isArray(data)) {
        const sorted = (data as KnowledgeBaseListItem[]).sort((a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        );
        setKnowledgeBases(sorted);
      } else {
        setKnowledgeBases([]);
      }
      if (Array.isArray(data)) {
        const sorted = (data as KnowledgeBaseListItem[]).sort((a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        );
        setKnowledgeBases(sorted);
      } else {
        setKnowledgeBases([]);
      }
    } catch {
      setKnowledgeBases([]);
    } finally {
      setIsKnowledgeBasesLoading(false);
    }
  }, [BACKEND_URL, getUserId]);

  // Consolidated effect for handling mobile back button / history
  useEffect(() => {
    const isAnyModalOpen = !!(activeKnowledgeBase || isCreateTextOpen || isAddFilesOpen || isAddUrlOpen || confirmDeleteId || renameId);

    const handlePopState = (event: PopStateEvent) => {
      if (activeKnowledgeBase) {
        setActiveKnowledgeBase(null);
      } else {
        setIsCreateTextOpen(false);
        setIsAddFilesOpen(false);
        setIsAddUrlOpen(false);
        setConfirmDeleteId(null);
        setRenameId(null);
      }
    };

    if (isAnyModalOpen) {
      window.history.pushState({ modal: 'kb-action' }, '', '');
      window.addEventListener('popstate', handlePopState);
    }

    return () => window.removeEventListener('popstate', handlePopState);
  }, [activeKnowledgeBase, isCreateTextOpen, isAddFilesOpen, isAddUrlOpen, confirmDeleteId, renameId]);



  // Consolidated effect for handling mobile back button / history
  useEffect(() => {
    const isAnyModalOpen = !!(activeKnowledgeBase || isCreateTextOpen || isAddFilesOpen || isAddUrlOpen || confirmDeleteId || renameId);

    const handlePopState = (event: PopStateEvent) => {
      if (activeKnowledgeBase) {
        setActiveKnowledgeBase(null);
      } else {
        setIsCreateTextOpen(false);
        setIsAddFilesOpen(false);
        setIsAddUrlOpen(false);
        setConfirmDeleteId(null);
        setRenameId(null);
      }
    };

    if (isAnyModalOpen) {
      window.history.pushState({ modal: 'kb-action' }, '', '');
      window.addEventListener('popstate', handlePopState);
    }

    return () => window.removeEventListener('popstate', handlePopState);
  }, [activeKnowledgeBase, isCreateTextOpen, isAddFilesOpen, isAddUrlOpen, confirmDeleteId, renameId]);



  useEffect(() => {
    fetchKnowledgeBases();
  }, [fetchKnowledgeBases]);





  const handleCreateText = async () => {
    const userId = getUserId();
    if (!BACKEND_URL || !userId || !textName.trim() || !textContent.trim()) return;

    setIsCreatingText(true);
    try {
      const formData = new FormData();
      formData.append("user_id", userId);
      formData.append("name", textName.trim());
      formData.append("kb_type", "text");
      formData.append("is_text", "true");
      formData.append("is_file", "false");
      formData.append("content", textContent.trim());

      const response = await fetch(`${BACKEND_URL}/knowledge-bases`, {
        method: "POST",
        headers: {
          "user-id": userId,
          "ngrok-skip-browser-warning": "true",
        },
        body: formData,
      });

      if (!response.ok) {
        throw new Error("Failed to create text knowledge base");
      }

      setIsCreateTextOpen(false);
      setTextName("");
      setTextContent("");
      await fetchKnowledgeBases();
    } catch (error) {
      console.error("Create text knowledge base failed:", error);
    } finally {
      setIsCreatingText(false);
    }
  };

  const handleAddFile = async () => {
    const userId = getUserId();
    if (!BACKEND_URL || !userId || !selectedFile) return;

    setIsAddingFile(true);
    try {
      const formData = new FormData();
      formData.append("user_id", userId);
      formData.append("name", selectedFile.name.replace(/\.[^.]+$/, "") || selectedFile.name);
      formData.append("kb_type", "file");
      formData.append("is_text", "false");
      formData.append("is_file", "true");
      formData.append("file", selectedFile);

      const response = await fetch(`${BACKEND_URL}/knowledge-bases`, {
        method: "POST",
        headers: {
          "user-id": userId,
          "ngrok-skip-browser-warning": "true",
        },
        body: formData,
      });

      if (!response.ok) {
        throw new Error("Failed to create file knowledge base");
      }

      setIsAddFilesOpen(false);
      setSelectedFile(null);
      await fetchKnowledgeBases();
    } catch (error) {
      console.error("Add file knowledge base failed:", error);
    } finally {
      setIsAddingFile(false);
    }
  };

  const handleAddUrl = async () => {
    const userId = getUserId();
    if (!BACKEND_URL || !userId || !urlName.trim() || !urlAddress.trim()) return;

    setIsAddingUrl(true);
    try {
      const formData = new FormData();
      formData.append("user_id", userId);
      formData.append("name", urlName.trim());
      formData.append("kb_type", "url");
      formData.append("url", urlAddress.trim());

      const response = await fetch(`${BACKEND_URL}/knowledge-bases`, {
        method: "POST",
        headers: {
          "user-id": userId,
          "ngrok-skip-browser-warning": "true",
        },
        body: formData,
      });

      if (!response.ok) {
        throw new Error("Failed to create URL knowledge base");
      }

      setIsAddUrlOpen(false);
      setUrlName("");
      setUrlAddress("");
      await fetchKnowledgeBases();
    } catch (error) {
      console.error("Add URL knowledge base failed:", error);
    } finally {
      setIsAddingUrl(false);
    }
  };

  const handleDeleteKB = async (kb_id: string) => {
    const userId = getUserId();
    if (!BACKEND_URL || !userId) return;

    try {
      const response = await fetch(`${BACKEND_URL}/knowledge-bases/${kb_id}?user_id=${encodeURIComponent(userId)}`, {
        method: "DELETE",
        headers: {
          "user-id": userId,
          "ngrok-skip-browser-warning": "true",
        },
      });

      if (!response.ok) throw new Error("Failed to delete KB");

      setKnowledgeBases(prev => prev.filter(k => k.id !== kb_id));
    } catch (error) {
      console.error("Delete KB failed:", error);
      console.error("Failed to delete knowledge base.");
    } finally {
      setConfirmDeleteId(null);
    }
  };

  const handleRenameKB = async (kb_id: string, newName: string) => {
    if (!newName.trim()) return;
    const userId = getUserId();
    if (!BACKEND_URL || !userId) return;

    try {
      const formData = new FormData();
      formData.append("name", newName.trim());

      const response = await fetch(`${BACKEND_URL}/knowledge-bases/${kb_id}?user_id=${encodeURIComponent(userId)}`, {
        method: "PATCH",
        headers: {
          "user-id": userId,
          "ngrok-skip-browser-warning": "true",
        },
        body: formData,
      });

      if (!response.ok) throw new Error("Failed to rename KB");

      setKnowledgeBases(prev => prev.map(k => k.id === kb_id ? { ...k, name: newName.trim() } : k));
    } catch (error) {
      console.error("Rename KB failed:", error);
      console.error("Failed to rename knowledge base.");
    } finally {
      setRenameId(null);
    }
  };

  const handleConfirmSave = async () => {
    if (confirmAction === "text") {
      await handleCreateText();
    } else if (confirmAction === "file") {
      await handleAddFile();
    } else if (confirmAction === "url") {
      await handleAddUrl();
    }
    setConfirmAction(null);
  };

  const formatDate = (value: string) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return value;
    }
    return date.toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  };

  const modalFontFamily = "'Segoe UI', 'Inter', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', sans-serif";

  return (
    <>
      {confirmDeleteId && (
        <ConfirmationModal
          title="Delete Document"
          message="Are you sure you want to delete this document from the knowledge base? This action cannot be undone."
          onConfirm={() => handleDeleteKB(confirmDeleteId)}
          onCancel={() => setConfirmDeleteId(null)}
        />
      )}

      {renameId && (
        <RenameModal
          currentName={knowledgeBases.find(k => k.id === renameId)?.name || ""}
          onConfirm={(name) => handleRenameKB(renameId, name)}
          onCancel={() => setRenameId(null)}
        />
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>

        <div>
          <h3 style={{ fontSize: 26, lineHeight: 1.2, marginBottom: 8, fontWeight: 600, letterSpacing: "0.2px" }}>Knowledge Base</h3>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 10, maxWidth: 640 }}>
          <button
            type="button"
            className="panel"
            onClick={() => setIsCreateTextOpen(true)}
            style={{
              textAlign: "left",
              minHeight: 78,
              display: "flex",
              alignItems: "center",
              gap: 10,
              cursor: "pointer",
              padding: "14px 16px",
            }}
          >
            <span style={{ fontSize: 16, lineHeight: 1 }}>
              T
            </span>
            <span style={{ fontSize: 20, fontWeight: 500, lineHeight: 1 }}>Create Text</span>
          </button>

          <button
            type="button"
            className="panel"
            onClick={() => setIsAddFilesOpen(true)}
            style={{
              textAlign: "left",
              minHeight: 78,
              display: "flex",
              alignItems: "center",
              gap: 10,
              cursor: "pointer",
              padding: "14px 16px",
            }}
          >
            <span style={{ fontSize: 16, lineHeight: 1 }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" stroke="currentColor" strokeWidth="1.5" />
                <path d="M14 2v6h6" stroke="currentColor" strokeWidth="1.5" />
                <path d="M8 13h8M8 17h5" stroke="currentColor" strokeWidth="1.5" />
              </svg>
            </span>
            <span style={{ fontSize: 20, fontWeight: 500, lineHeight: 1 }}>Add Files</span>
          </button>

          <button
            type="button"
            className="panel"
            onClick={() => setIsAddUrlOpen(true)}
            style={{
              textAlign: "left",
              minHeight: 78,
              display: "flex",
              alignItems: "center",
              gap: 10,
              cursor: "pointer",
              padding: "14px 16px",
            }}
          >
            <span style={{ fontSize: 16, lineHeight: 1 }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <span style={{ fontSize: 20, fontWeight: 500, lineHeight: 1 }}>Import URL</span>
          </button>
        </div>

        <div className="panel" style={{ minHeight: 180 }}>
          {isKnowledgeBasesLoading ? (
            <div style={{ color: "var(--muted-2)", fontSize: 14 }}>Loading knowledge bases...</div>
          ) : knowledgeBases.length === 0 ? (
            <div style={{ color: "var(--muted-2)", fontSize: 14 }}>No documents found</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "2fr 1fr auto",
                  gap: 10,
                  alignItems: "center",
                  padding: "0 12px 4px",
                  fontSize: 12,
                  color: "var(--muted-2)",
                  borderBottom: "1px solid var(--border)",
                  marginBottom: 2,
                }}
              >
                <span>Name</span>
                <span>Last updated</span>
                <span></span>
              </div>
              {knowledgeBases.map((kb, index) => {
                const isLastItem = knowledgeBases.length > 2 && index >= knowledgeBases.length - 2;
                return (
                  <div
                    key={kb.id}
                    style={{ position: "relative" }}
                  >
                    <div
                      onClick={() => setActiveKnowledgeBase(kb)}
                      style={{
                        width: "100%",
                        textAlign: "left",
                        padding: "10px 12px",
                        border: "1px solid var(--border)",
                        borderRadius: 8,
                        background: "var(--surface)",
                        cursor: "pointer",
                        display: "grid",
                        gridTemplateColumns: "2fr 1fr auto auto",
                        alignItems: "center",
                        gap: 10,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                        <div style={{ color: "var(--muted-2)", display: "flex", alignItems: "center", width: 24, justifyContent: "center" }}>
                          {kb.type === "url" && <ListLinkIcon />}
                          {kb.type === "text" && <ListTextIcon />}
                          {kb.type === "file" && <ListFileIcon />}
                        </div>
                        <div style={{ display: "flex", flexDirection: "column" }}>
                          <div style={{ fontSize: 14, fontWeight: 600, color: "var(--fg)" }}>{kb.name}</div>
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                        <div style={{ color: "var(--muted-2)", display: "flex", alignItems: "center", width: 24, justifyContent: "center" }}>
                          {kb.type === "url" && <ListLinkIcon />}
                          {kb.type === "text" && <ListTextIcon />}
                          {kb.type === "file" && <ListFileIcon />}
                        </div>
                        <div style={{ display: "flex", flexDirection: "column" }}>
                          <div style={{ fontSize: 14, fontWeight: 600, color: "var(--fg)" }}>{kb.name}</div>
                        </div>
                      </div>
                      <div style={{ fontSize: 12, color: "var(--muted)" }}>{formatDate(kb.created_at)}</div>

                      <div style={{ position: "relative" }}>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setMenuOpenId(menuOpenId === kb.id ? null : kb.id);
                          }}
                          onMouseEnter={(e) => e.currentTarget.style.background = "var(--surface-2)"}
                          onMouseLeave={(e) => e.currentTarget.style.background = "transparent"}
                          style={{
                            width: 26, height: 26, borderRadius: 6,
                            border: "none", background: "transparent",
                            color: "var(--muted-2)",
                            display: "flex", alignItems: "center", justifyContent: "center",
                            cursor: "pointer", transition: "background 0.1s", padding: 0,
                          }}
                        >
                          <DotsIcon />
                        </button>

                        {menuOpenId === kb.id && (
                          <>
                            <div
                              style={{ position: "fixed", inset: 0, zIndex: 150 }}
                              onClick={(e) => { e.stopPropagation(); setMenuOpenId(null); }}
                            />
                            <div
                              style={{
                                position: "absolute",
                                right: 0,
                                top: isLastItem ? "auto" : "100%",
                                bottom: isLastItem ? "100%" : "auto",
                                marginTop: isLastItem ? 0 : 6,
                                marginBottom: isLastItem ? 6 : 0,
                                background: "var(--bg)",
                                border: "1px solid var(--border-2)",
                                borderRadius: 10,
                                boxShadow: "0 10px 30px rgba(0,0,0,0.5)",
                                minWidth: 130,
                                zIndex: 160,
                              }}
                            >
                              {[
                                { label: "Rename", icon: "✎" },
                                { label: "Delete", icon: "✕", danger: true },
                              ].map((item, i) => (
                                <div
                                  key={item.label}
                                  role="button"
                                  tabIndex={0}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setMenuOpenId(null);
                                    if (item.label === "Delete") setConfirmDeleteId(kb.id);
                                    if (item.label === "Rename") setRenameId(kb.id);
                                  }}
                                  onMouseEnter={(e) => e.currentTarget.style.background = item.danger ? "rgba(255,85,85,0.12)" : "var(--surface)"}
                                  onMouseLeave={(e) => e.currentTarget.style.background = "var(--bg)"}
                                  style={{
                                    display: "flex", alignItems: "center", gap: 8,
                                    padding: "8px 12px", fontSize: 12, fontWeight: 500,
                                    color: item.danger ? "#ff5555" : "var(--fg)",
                                    cursor: "pointer", background: "var(--bg)",
                                    borderTop: i > 0 ? "1px solid var(--border)" : "none",
                                    transition: "background 0.1s",
                                  }}
                                >
                                  <span style={{ fontSize: 12, opacity: 0.6 }}>{item.icon}</span>
                                  {item.label}
                                </div>
                              ))}
                            </div>
                          </>
                        )}
                      </div>

                      <span style={{ color: "var(--muted-2)", fontSize: 16 }}>›</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {activeKnowledgeBase && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.65)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 230,
            padding: 12,
          }}
          onClick={() => setActiveKnowledgeBase(null)}
        >
          <div
            className="panel"
            style={{
              width: "calc(100vw - 24px)",
              height: "calc(100vh - 24px)",
              borderRadius: 14,
              padding: 0,
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
              fontFamily: "'Segoe UI', 'Inter', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', sans-serif",
            }}
            onClick={(event) => event.stopPropagation()}
          >
            <div
              style={{
                borderBottom: "1px solid var(--border)",
                padding: "16px 18px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 14,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 10,
                    border: "1px solid var(--border)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    background: "var(--surface-2)",
                    color: "var(--muted-2)"
                    color: "var(--muted-2)"
                  }}
                >
                  {activeKnowledgeBase.type === "url" && <ListLinkIcon />}
                  {activeKnowledgeBase.type === "text" && <ListTextIcon />}
                  {activeKnowledgeBase.type === "file" && <ListFileIcon />}
                  {activeKnowledgeBase.type === "url" && <ListLinkIcon />}
                  {activeKnowledgeBase.type === "text" && <ListTextIcon />}
                  {activeKnowledgeBase.type === "file" && <ListFileIcon />}
                </div>
                <div>
                  <div style={{ color: "var(--muted-2)", fontSize: 12, fontWeight: 500, letterSpacing: "0.2px", marginBottom: 3 }}>Knowledge Base</div>
                  <div style={{ fontSize: 22, fontWeight: 600, lineHeight: 1.2, color: "var(--fg)" }}>{activeKnowledgeBase.name}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveKnowledgeBase(null)}
                style={{
                  border: "1px solid var(--border)",
                  background: "var(--surface)",
                  color: "var(--fg)",
                  borderRadius: 10,
                  padding: "8px 12px",
                  fontSize: 13,
                  fontWeight: 500,
                  letterSpacing: "0.15px",
                  cursor: "pointer",
                }}
              >
                Close
              </button>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 0,
                flex: 1,
                minHeight: 0,
              }}
            >
              <div style={{ padding: "18px", borderRight: "1px solid var(--border)", overflow: "auto", overscrollBehavior: "contain" }}>
                <div style={{ marginBottom: 14 }}>
                  <div style={{ fontSize: 12, fontWeight: 500, letterSpacing: "0.2px", color: "var(--muted-2)" }}>Type</div>
                  <div style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.4, textTransform: "capitalize", color: "var(--fg)" }}>{activeKnowledgeBase.type}</div>
                </div>
                <div style={{ marginBottom: 14 }}>
                  <div style={{ fontSize: 12, fontWeight: 500, letterSpacing: "0.2px", color: "var(--muted-2)" }}>Last Updated</div>
                  <div style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.4, color: "var(--fg)" }}>{formatDate(activeKnowledgeBase.created_at)}</div>
                </div>
              </div>

              <div style={{ padding: "18px", overflow: "auto", overscrollBehavior: "contain" }}>
                <div style={{ fontSize: 22, fontWeight: 600, letterSpacing: "0.1px", marginBottom: 10, color: "var(--fg)" }}>Document Details</div>
                <div
                  style={{
                    border: "1px solid var(--border)",
                    borderRadius: 12,
                    background: "var(--surface)",
                    padding: 14,
                    minHeight: 220,
                  }}
                >
                  <div style={{ fontSize: 14, fontWeight: 400, lineHeight: 1.5, color: "var(--muted)", marginBottom: 8 }}>
                    Name: <span style={{ fontWeight: 600, color: "var(--fg)" }}>{activeKnowledgeBase.name}</span>
                  </div>


                  <KBMetaPreview meta={activeKnowledgeBase.kb_metadata} />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {isAddFilesOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.65)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 200,
            padding: 20,
          }}
          onClick={() => setIsAddFilesOpen(false)}
        >
          <div
            className="panel"
            style={{
              width: "100%",
              maxWidth: 520,
              borderRadius: 18,
              padding: 18,
              fontFamily: modalFontFamily,
            }}
            onClick={(event) => event.stopPropagation()}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 18 }}>
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 10,
                  border: "1px solid var(--border)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  background: "var(--surface-2)",
                }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" stroke="currentColor" strokeWidth="1.5" />
                  <path d="M14 2v6h6" stroke="currentColor" strokeWidth="1.5" />
                  <path d="M8 13h8M8 17h5" stroke="currentColor" strokeWidth="1.5" />
                </svg>
              </div>
              <h3 style={{ margin: 0, fontSize: 24, fontWeight: 600, letterSpacing: "0.2px", color: "var(--fg)" }}>Add Files</h3>
            </div>

            <div
              style={{
                border: "1px solid var(--border)",
                borderRadius: 14,
                background: "var(--surface)",
                padding: 18,
                minHeight: 186,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                textAlign: "center",
              }}
            >
              <label style={{ cursor: "pointer" }}>
                <input
                  type="file"
                  style={{ display: "none" }}
                  onChange={(event) => setSelectedFile(event.target.files?.[0] || null)}
                />
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
                  <div
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: 12,
                      border: "1px solid var(--border)",
                      background: "var(--surface-2)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <path d="M12 16V8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                      <path d="M8.5 11.5L12 8l3.5 3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                      <path d="M5 16.5A4.5 4.5 0 0 1 6.5 8h1A6.5 6.5 0 0 1 19 13.5a4 4 0 0 1-1 7.9H7a4 4 0 0 1-2-7.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </div>
                  <div style={{ fontSize: 16, fontWeight: 700, lineHeight: 1.4, color: "var(--fg)" }}>Click or drag files to upload</div>
                  <div style={{ fontSize: 13, color: "var(--muted-2)", fontWeight: 500 }}>Up to 21 MB each.</div>
                  {selectedFile ? (
                    <div style={{ fontSize: 12, color: "var(--fg)", fontWeight: 600 }}>Selected: {selectedFile.name}</div>
                  ) : null}
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "center", marginTop: 2 }}>
                    {['epub', 'pdf', 'docx', 'txt', 'html', 'md'].map((type) => (
                      <span
                        key={type}
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          letterSpacing: "0.3px",
                          padding: "3px 8px",
                          borderRadius: 999,
                          border: "1px solid var(--border)",
                          color: "var(--muted-2)",
                          background: "var(--surface-2)",
                        }}
                      >
                        {type}
                      </span>
                    ))}
                  </div>
                </div>
              </label>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 18, position: "relative" }}>
              <AnimatePresence>
                {showFileValidation && (
                  <motion.div
                    initial={{ opacity: 0, y: 10, scale: 0.9 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 10, scale: 0.9 }}
                    style={{
                      position: "absolute",
                      bottom: "calc(100% + 12px)",
                      right: 0,
                      background: "var(--bg)",
                      border: "1px solid #ff4d4d",
                      padding: "10px 14px",
                      borderRadius: 10,
                      boxShadow: "0 8px 30px rgba(255, 77, 77, 0.15)",
                      zIndex: 300,
                      color: "#ff4d4d",
                      fontSize: 12,
                      fontWeight: 600,
                      pointerEvents: "none",
                      whiteSpace: "nowrap",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span>Please select a file to upload</span>
                    </div>
                    <div style={{
                      position: "absolute",
                      top: "100%",
                      right: 24,
                      width: 0, height: 0,
                      borderLeft: "6px solid transparent",
                      borderRight: "6px solid transparent",
                      borderTop: "6px solid #ff4d4d",
                    }} />
                  </motion.div>
                )}
              </AnimatePresence>

              <button
                type="button"
                onMouseEnter={() => {
                  if (!selectedFile) {
                    setShowFileValidation(true);
                  }
                }}
                onMouseLeave={() => setShowFileValidation(false)}
                onClick={() => {
                  if (!selectedFile) return;
                  setConfirmAction("file");
                }}
                style={{
                  border: "none",
                  background: "var(--fg)",
                  background: "var(--fg)",
                  color: "var(--bg)",
                  borderRadius: 12,
                  padding: "10px 16px",
                  fontSize: 14,
                  fontWeight: 600,
                  letterSpacing: "0.2px",
                  cursor: (!selectedFile || isAddingFile) ? "not-allowed" : "pointer",
                  transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
                  boxShadow: "0 4px 12px rgba(0,0,0,0.1)",
                }}
              >
                {isAddingFile ? "Adding..." : "Upload File"}
              </button>
            </div>
          </div>
        </div>
      )}
      {isCreateTextOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.65)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 200,
            padding: 20,
          }}
          onClick={() => setIsCreateTextOpen(false)}
        >
          <div
            className="panel"
            style={{
              width: "100%",
              maxWidth: 760,
              borderRadius: 18,
              padding: 18,
              fontFamily: modalFontFamily,
            }}
            onClick={(event) => event.stopPropagation()}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 18 }}>
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 10,
                  border: "1px solid var(--border)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 18,
                  lineHeight: 1,
                  background: "var(--surface-2)",
                }}
              >
                T
              </div>
              <h3 style={{ margin: 0, fontSize: 24, fontWeight: 600, letterSpacing: "0.2px", color: "var(--fg)" }}>Create Text</h3>
            </div>

            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8, letterSpacing: "0.4px", textTransform: "uppercase", color: "var(--muted-2)" }}>Text Name</div>
              <input
                type="text"
                placeholder="Enter a name for your text"
                value={textName}
                onChange={(event) => setTextName(event.target.value)}
                style={{
                  width: "100%",
                  padding: "14px",
                  borderRadius: 12,
                  border: "1px solid var(--border)",
                  fontSize: 14,
                  fontWeight: 500,
                  lineHeight: 1.45,
                  background: "var(--surface)",
                  color: "var(--fg)",
                  outline: "none",
                }}
              />
            </div>

            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8, letterSpacing: "0.4px", textTransform: "uppercase", color: "var(--muted-2)" }}>Text Content</div>
              <textarea
                placeholder="Enter your text content here"
                value={textContent}
                onChange={(event) => setTextContent(event.target.value)}
                style={{
                  width: "100%",
                  minHeight: 120,
                  padding: "14px",
                  borderRadius: 12,
                  border: "1px solid var(--border)",
                  fontSize: 14,
                  fontWeight: 500,
                  lineHeight: 1.5,
                  background: "var(--surface)",
                  color: "var(--fg)",
                  resize: "vertical",
                  outline: "none",
                }}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 18, position: "relative" }}>
              <AnimatePresence>
                {showTextValidation && (
                  <motion.div
                    initial={{ opacity: 0, y: 10, scale: 0.9 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 10, scale: 0.9 }}
                    style={{
                      position: "absolute",
                      bottom: "calc(100% + 12px)",
                      right: 0,
                      background: "var(--bg)",
                      border: "1px solid #ff4d4d",
                      padding: "10px 14px",
                      borderRadius: 10,
                      boxShadow: "0 8px 30px rgba(255, 77, 77, 0.15)",
                      zIndex: 300,
                      color: "#ff4d4d",
                      fontSize: 12,
                      fontWeight: 600,
                      pointerEvents: "none",
                      whiteSpace: "nowrap",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span>Please fill in both Name and Content</span>
                    </div>
                    <div style={{
                      position: "absolute",
                      top: "100%",
                      right: 24,
                      width: 0, height: 0,
                      borderLeft: "6px solid transparent",
                      borderRight: "6px solid transparent",
                      borderTop: "6px solid #ff4d4d",
                    }} />
                  </motion.div>
                )}
              </AnimatePresence>

              <button
                type="button"
                onMouseEnter={() => {
                  if (!textName.trim() || !textContent.trim()) {
                    setShowTextValidation(true);
                  }
                }}
                onMouseLeave={() => setShowTextValidation(false)}
                onClick={() => {
                  if (!textName.trim() || !textContent.trim()) return;
                  setConfirmAction("text");
                }}
                style={{
                  border: "none",
                  background: isCreatingText ? "#6b7280" : "var(--fg)",
                  color: "var(--bg)",
                  borderRadius: 12,
                  padding: "10px 16px",
                  fontSize: 14,
                  fontWeight: 600,
                  letterSpacing: "0.2px",
                  cursor: (!textName.trim() || !textContent.trim() || isCreatingText) ? "not-allowed" : "pointer",
                  transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
                  boxShadow: "0 4px 12px rgba(0,0,0,0.1)",
                }}
              >
                {isCreatingText ? "Creating..." : "Save as Text"}
              </button>
            </div>
          </div>
        </div>
      )}

      {isAddUrlOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.65)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 200,
            padding: 20,
          }}
          onClick={() => setIsAddUrlOpen(false)}
        >
          <div
            className="panel"
            style={{
              width: "100%",
              maxWidth: 520,
              borderRadius: 18,
              padding: 18,
              fontFamily: modalFontFamily,
            }}
            onClick={(event) => event.stopPropagation()}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 18 }}>
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 10,
                  border: "1px solid var(--border)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  background: "var(--surface-2)",
                }}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
              <h3 style={{ margin: 0, fontSize: 24, fontWeight: 600, letterSpacing: "0.2px", color: "var(--fg)" }}>Import URL</h3>
            </div>

            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8, letterSpacing: "0.4px", textTransform: "uppercase", color: "var(--muted-2)" }}>URL Name</div>
              <input
                type="text"
                placeholder="e.g. Documentation Hub"
                value={urlName}
                onChange={(event) => setUrlName(event.target.value)}
                style={{
                  width: "100%",
                  padding: "14px",
                  borderRadius: 12,
                  border: "1px solid var(--border)",
                  fontSize: 14,
                  fontWeight: 500,
                  lineHeight: 1.45,
                  background: "var(--surface)",
                  color: "var(--fg)",
                  outline: "none",
                }}
              />
            </div>

            <div style={{ marginBottom: 18 }}>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8, letterSpacing: "0.4px", textTransform: "uppercase", color: "var(--muted-2)" }}>URL Address</div>
              <input
                type="url"
                type="url"
                placeholder="https://example.com/docs"
                value={urlAddress}
                onChange={(event) => setUrlAddress(event.target.value)}
                style={{
                  width: "100%",
                  padding: "14px",
                  borderRadius: 12,
                  border: "1px solid var(--border)",
                  fontSize: 14,
                  fontWeight: 500,
                  lineHeight: 1.45,
                  background: "var(--surface)",
                  color: "var(--fg)",
                  outline: "none",
                }}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", position: "relative" }}>
              <AnimatePresence>
                {showUrlValidation && (
                  <motion.div
                    initial={{ opacity: 0, y: 10, scale: 0.9 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 10, scale: 0.9 }}
                    style={{
                      position: "absolute",
                      bottom: "calc(100% + 12px)",
                      right: 0,
                      background: "var(--bg)",
                      border: "1px solid #ff4d4d",
                      padding: "10px 14px",
                      borderRadius: 10,
                      boxShadow: "0 8px 30px rgba(255, 77, 77, 0.15)",
                      zIndex: 300,
                      color: "#ff4d4d",
                      fontSize: 12,
                      fontWeight: 600,
                      pointerEvents: "none",
                      whiteSpace: "nowrap",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span>
                        {!urlName.trim() || !urlAddress.trim() 
                          ? "Please fill in both Name and URL" 
                          : "Only enter URL"}
                      </span>
                      <span>
                        {!urlName.trim() || !urlAddress.trim() 
                          ? "Please fill in both Name and URL" 
                          : "Only enter URL"}
                      </span>
                    </div>
                    <div style={{
                      position: "absolute",
                      top: "100%",
                      right: 24,
                      width: 0, height: 0,
                      borderLeft: "6px solid transparent",
                      borderRight: "6px solid transparent",
                      borderTop: "6px solid #ff4d4d",
                    }} />
                  </motion.div>
                )}
              </AnimatePresence>

              <button
                type="button"
                onMouseEnter={() => {
                  const isValidUrl = /^https?:\/\/.+/.test(urlAddress.trim());
                  if (!urlName.trim() || !urlAddress.trim() || !isValidUrl) {
                  const isValidUrl = /^https?:\/\/.+/.test(urlAddress.trim());
                  if (!urlName.trim() || !urlAddress.trim() || !isValidUrl) {
                    setShowUrlValidation(true);
                  }
                }}
                onMouseLeave={() => setShowUrlValidation(false)}
                onClick={() => {
                  const isValidUrl = /^https?:\/\/.+/.test(urlAddress.trim());
                  if (!urlName.trim() || !urlAddress.trim() || !isValidUrl) return;
                  const isValidUrl = /^https?:\/\/.+/.test(urlAddress.trim());
                  if (!urlName.trim() || !urlAddress.trim() || !isValidUrl) return;
                  setConfirmAction("url");
                }}
                style={{
                  border: "none",
                  background: isAddingUrl ? "#6b7280" : "var(--fg)",
                  color: "var(--bg)",
                  borderRadius: 12,
                  padding: "10px 16px",
                  fontSize: 14,
                  fontWeight: 600,
                  letterSpacing: "0.2px",
                  cursor: (!urlName.trim() || !urlAddress.trim() || isAddingUrl) ? "not-allowed" : "pointer",
                  transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
                  boxShadow: "0 4px 12px rgba(0,0,0,0.1)",
                }}
              >
                {isAddingUrl ? "Adding..." : "Import URL"}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmAction && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.65)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 240,
            padding: 20,
          }}
          onClick={() => setConfirmAction(null)}
        >
          <div
            className="panel"
            style={{
              width: "100%",
              maxWidth: 420,
              borderRadius: 14,
              padding: 18,
              fontFamily: modalFontFamily,
            }}
            onClick={(event) => event.stopPropagation()}
          >
            <h3 style={{ marginBottom: 8, fontSize: 18, fontWeight: 700, lineHeight: 1.3, color: "var(--fg)" }}>Confirm Save</h3>
            <p style={{ fontSize: 14, lineHeight: 1.5, color: "var(--muted)", marginBottom: 16 }}>
              {confirmAction === "text"
                ? "Save this text knowledge base?"
                : confirmAction === "url"
                  ? "Import content from this URL?"
                  : "Save this file knowledge base?"}
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                style={{
                  border: "1px solid var(--border)",
                  background: "var(--surface)",
                  color: "var(--fg)",
                  borderRadius: 10,
                  padding: "9px 14px",
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmSave}
                style={{
                  border: "none",
                  background: "#111",
                  color: "#fff",
                  borderRadius: 10,
                  padding: "9px 14px",
                  fontSize: 14,
                  fontWeight: 600,
                  letterSpacing: "0.2px",
                  cursor: "pointer",
                }}
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
