import katex from 'katex';
import 'katex/dist/katex.min.css';

export function MathText({ value }: { value: string }) {
  return <>{value.split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g).map((part, index) => {
    if (!part.startsWith('$') || !part.endsWith('$')) return <span key={index}>{part}</span>;
    const displayMode = part.startsWith('$$');
    try {
      return <span key={index} dangerouslySetInnerHTML={{ __html: katex.renderToString(part.slice(displayMode ? 2 : 1, displayMode ? -2 : -1), { displayMode, throwOnError: true, trust: false }) }} />;
    } catch { return <span key={index}>{part}</span>; }
  })}</>;
}
