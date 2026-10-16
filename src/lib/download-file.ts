/** Download generated content without keeping object URLs alive. */
export function downloadFile(fileName: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  try {
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = fileName;
    document.body.appendChild(anchor);
    try { anchor.click(); } finally { anchor.remove(); }
  } finally { window.setTimeout(() => URL.revokeObjectURL(url), 0); }
}
