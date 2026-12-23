"use client";

import { useEffect, useRef, useState } from "react";

export type FilterOption = {
  value: string;
  label: string;
};

type FilterDropdownProps = {
  value: string;
  options: FilterOption[];
  onChange: (value: string) => void;
  prefix?: string;
  minWidth?: number;
  fullWidth?: boolean;
  disabled?: boolean;
  accentBorder?: boolean;
};

export default function FilterDropdown({
  value,
  options,
  onChange,
  prefix,
  minWidth = 132,
  fullWidth = false,
  disabled = false,
  accentBorder = false,
}: FilterDropdownProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  const activeOption = options.find((o) => o.value === value) || options[0];
  const displayLabel = prefix && activeOption
    ? activeOption.label.startsWith(prefix)
      ? activeOption.label
      : `${prefix}: ${activeOption.label}`
    : activeOption?.label || "";

  return (
    <div ref={containerRef} style={{ position: "relative", flexShrink: 0, width: fullWidth ? "100%" : "auto" }}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        style={{
          height: 36,
          width: fullWidth ? "100%" : "auto",
          minWidth: fullWidth ? 0 : minWidth,
          padding: "0 12px",
          borderRadius: 9,
          border: accentBorder
            ? "1px solid rgba(6, 182, 212, 0.5)"
            : open
              ? "1px solid var(--border-2)"
              : "1px solid var(--border)",
          background: fullWidth ? "var(--bg)" : "var(--surface)",
          color: "var(--fg)",
          fontSize: 12.5,
          fontWeight: fullWidth ? 400 : 500,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          cursor: disabled ? "not-allowed" : "pointer",
          opacity: disabled ? 0.6 : 1,
          whiteSpace: "nowrap",
          outline: "none",
          transition: "border-color 140ms ease, background 140ms ease",
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{displayLabel}</span>
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{
            color: "var(--muted)",
            transform: open ? "rotate(180deg)" : "rotate(0deg)",
            transition: "transform 150ms ease",
            flexShrink: 0,
          }}
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && (
        <div
          style={{
            position: "absolute",
            top: "calc(100% + 6px)",
            right: 0,
            minWidth: "100%",
            width: fullWidth ? "100%" : "max-content",
            maxWidth: fullWidth ? "100%" : 260,
            maxHeight: 260,
            overflowY: "auto",
            background: "var(--popover-bg)",
            border: "1px solid var(--border-2)",
            borderRadius: 10,
            padding: 5,
            boxShadow: "var(--shadow)",
            zIndex: 500,
          }}
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                style={{
                  width: "100%",
                  padding: "7px 10px",
                  borderRadius: 7,
                  border: "none",
                  background: isSelected ? "var(--surface-2)" : "transparent",
                  color: isSelected ? "var(--fg)" : "var(--muted)",
                  fontSize: 12.5,
                  fontWeight: isSelected ? 600 : 400,
                  textAlign: "left",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                }}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{opt.label}</span>
                {isSelected && (
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#06b6d4" strokeWidth="2.5">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
