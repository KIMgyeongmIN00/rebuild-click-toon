import { Stage, Window, Button } from '../../kit'
import { Box, Images, Layers2, Plus } from 'lucide-react'
import '../clicktoon-shared/style.css'
import './gallery.css'

export default function ClicktoonGallery() {
  return <Stage width={850} height={520} compact={{ below: 560, width: 358, height: 360 }} className="ct-lab ct-lavender cg-stage">
    {(_state, _rect, layout) => <Window className="ct-window" title="클릭툰 스튜디오"><div className="ct-shell">
      {layout !== 'compact' && <aside className="ct-side"><div className="ct-wordmark">clicktoon<span>.</span></div><div className="ct-nav"><Box size={16}/> 포즈 작업실</div><div className="ct-nav"><Layers2 size={16}/> 내 캐릭터</div><div className="ct-nav active"><Images size={16}/> 내 작품</div><div className="ct-side-note">나만의 이야기를<br/>천천히 만들어 보세요.</div></aside>}
      <main className="cg-main"><div className="cg-head"><div><div className="ct-eyebrow">MY STUDIO / GALLERY</div><div className="ct-title">내 작품</div><div className="ct-sub">만들어 온 장면들을 한곳에서 만나보세요.</div></div>{layout !== 'compact' && <Button size="large" className="cg-action" icon={<Plus size={13}/>}>새 장면 만들기</Button>}</div>
        <div className="cg-strip"><span>모든 작품</span><span>최근 만든 순</span></div><div className="cg-grid">
          <article className="cg-card"><div className="cg-art cg-art-one"/><div className="cg-name">첫 번째 이야기</div><div className="cg-meta">나만 보기 · 예시 이미지</div></article>
          {layout !== 'compact' && <><article className="cg-card"><div className="cg-art cg-art-two"/><div className="cg-name">작은 오후의 장면</div><div className="cg-meta">나만 보기 · 예시 이미지</div></article><article className="cg-card"><div className="cg-art cg-art-three"/><div className="cg-name">나의 캐릭터</div><div className="cg-meta">나만 보기 · 예시 이미지</div></article></>}
        </div><div className="cg-foot">작품은 기본적으로 나만 볼 수 있어요.</div>
      </main>
    </div></Window>}
  </Stage>
}
