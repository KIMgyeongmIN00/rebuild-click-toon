import { Stage, Window, Button } from '../../kit'
import { Box, Images, Layers2, RotateCcw, SlidersHorizontal, Move3d } from 'lucide-react'
import './style.css'

// A still: an approachable editor, not a functional product or a live 3D view.
export function ClicktoonStage({ palette }: { palette: 'sage' | 'clay' | 'ink' | 'lavender' }) {
  return <Stage width={850} height={520} compact={{ below: 560, width: 358, height: 360 }} className={`ct-lab ct-${palette}`}>
    {(_state, _rect, layout) => <Window className="ct-window" title="클릭툰 스튜디오">
      <div className="ct-shell">
        {layout !== 'compact' && <aside className="ct-side"><div className="ct-wordmark">clicktoon<span>.</span></div><div className="ct-nav active"><Box size={16}/> 포즈 작업실</div><div className="ct-nav"><Layers2 size={16}/> 내 캐릭터</div><div className="ct-nav"><Images size={16}/> 내 작품</div><div className="ct-side-note">나만의 이야기를<br/>천천히 만들어 보세요.</div></aside>}
        <main className="ct-main"><div className="ct-heading"><div><div className="ct-eyebrow">MY STUDIO / POSE</div><div className="ct-title">포즈 작업실</div><div className="ct-sub">마음속 장면을 자유롭게 만들어 보세요.</div></div></div>
          <div className="ct-work"><div className="ct-canvas"><div className="ct-canvas-top"><span>자유롭게 포즈를 조정해 보세요</span><Move3d size={16}/></div><svg className="ct-figure" viewBox="0 0 220 260" role="img" aria-label="포즈 모델 예시"><ellipse cx="110" cy="241" rx="66" ry="7" fill="var(--figure-shadow)"/><circle cx="109" cy="40" r="25" fill="var(--figure)"/><path d="M88 76 Q110 66 132 76 L140 122 Q111 136 80 122 Z" fill="var(--figure)"/><path d="M84 82 Q67 96 53 121 M136 82 Q148 99 168 105 M92 128 Q86 158 80 192 M127 128 Q138 156 148 189" fill="none" stroke="var(--figure)" strokeWidth="17" strokeLinecap="round"/><path d="M52 122 Q44 131 38 135 M169 105 Q182 98 188 86 M79 194 L75 223 M149 191 L156 220" fill="none" stroke="var(--figure)" strokeWidth="13" strokeLinecap="round"/><g fill="var(--accent)"><circle cx="84" cy="82" r="4"/><circle cx="136" cy="82" r="4"/><circle cx="53" cy="121" r="4"/><circle cx="168" cy="105" r="4"/><circle cx="92" cy="128" r="4"/><circle cx="127" cy="128" r="4"/><circle cx="80" cy="192" r="4"/><circle cx="148" cy="189" r="4"/></g></svg><div className="ct-hint">드래그해서 시점을 바꿔보세요</div><div className="ct-tools"><span>정면</span><span>측면</span><span><RotateCcw size={13}/></span></div></div>
          {layout !== 'compact' && <aside className="ct-panel"><div className="ct-panel-title">포즈 설정 <SlidersHorizontal size={15}/></div><div className="ct-label">인물</div><div className="ct-choice"><span className="ct-dot"/> 인물 01 <span>선택됨</span></div><div className="ct-label">포즈 프리셋</div><div className="ct-presets"><div>편안하게</div><div>서 있기</div><div>앉아 있기</div><div>손 흔들기</div></div><div className="ct-panel-bottom"><div>준비가 되셨나요?</div><small>상상한 장면을 이미지로 만들어요.</small><Button variant="primary" size="large">이미지 만들기</Button></div></aside>}</div>
        </main>
      </div>
    </Window>}
  </Stage>
}
