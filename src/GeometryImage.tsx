import { useEffect, useRef, useState } from 'react';
import { imageBlob } from './client';

export function GeometryImage({ assetId, alt = '기하 문제 그림', onReady }: { assetId: string; alt?: string; onReady?: () => void }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  const ready = useRef(onReady); ready.current = onReady;
  useEffect(() => {
    let active = true; let objectUrl = '';
    setUrl(''); setFailed(false);
    imageBlob(assetId).then(blob => {
      objectUrl = URL.createObjectURL(blob);
      if (active) setUrl(objectUrl); else URL.revokeObjectURL(objectUrl);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [assetId]);
  return failed ? <p className="error">그림을 불러오지 못했습니다. 연결을 확인하고 문제를 다시 열어 주세요.</p>
    : url ? <img className="geometry-problem-image" src={url} alt={alt} onLoad={() => ready.current?.()} onError={() => setFailed(true)} />
    : <p className="hint">그림을 불러오는 중…</p>;
}
