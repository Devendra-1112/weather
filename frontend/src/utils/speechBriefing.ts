/** Utilities for formatting and exporting grounded AI weather briefings as spoken podcast scripts. */

export function sanitizeBriefingForSpeech(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/°C\b/g, ' degrees Celsius')
    .replace(/°F\b/g, ' degrees Fahrenheit')
    .replace(/\bkm\/h\b/g, 'kilometers per hour')
    .replace(/\s+/g, ' ')
    .trim();
}

export function downloadBriefingTranscript(filenameBase: string, content: string): void {
  const safeName = filenameBase.toLowerCase().replace(/[^a-z0-9-_]+/g, '_').replace(/^_+|_+$/g, '') || 'climatecast_briefing';
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${safeName}.txt`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
