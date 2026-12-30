// 캐릭터 만들기 5단계의 선택지와 규칙(순수 함수). 항목을 늘릴 때는 목록에 더하기만 한다: 고른 값은
// 이름 그대로 characters.meta.creation에 저장되므로 있던 이름을 바꾸거나 지우지 않는다.
import type { CharacterMeta, Creation, CreationChoice, CreationKey } from "@/types/character";

export const CUSTOM_MAX = 30;
export const DETAIL_MAX = 100;
export const NOTE_MAX = 300;
export const NAME_MAX = 40;
/** One generation takes at most these pictures of each kind. */
export const REFERENCE_LIMITS = { style: 3, outfit: 3, mood: 3 } as const;
export type ReferenceRole = keyof typeof REFERENCE_LIMITS;

type Outfit = { label: string; note: string; jobs?: string[] };
type Genre = { label: string; jobs: string[]; outfits: Outfit[]; props: string[] };

export const GENRES: Genre[] = [
  { label: "현대 일상", jobs: ["대학생", "취업 준비생", "카페 직원", "프리랜서", "자영업자", "배달 기사", "주부"],
    outfits: [{ label: "후드티와 청바지", note: "편한 후드티, 일자 청바지", jobs: ["대학생", "취업 준비생"] }, { label: "셔츠와 면바지", note: "단정한 셔츠, 밝은 면바지", jobs: ["프리랜서", "자영업자"] }, { label: "니트와 롱스커트", note: "부드러운 니트, 긴 치마" }, { label: "앞치마 차림", note: "흰 셔츠 위 앞치마", jobs: ["카페 직원", "주부"] }],
    props: ["백팩", "이어폰", "휴대폰", "커피", "에코백", "캡모자"] },
  { label: "로맨스", jobs: ["재벌 2세", "플로리스트", "작가", "아이돌", "의사", "비서", "셰프"],
    outfits: [{ label: "맞춤 정장", note: "몸에 맞는 짙은 정장", jobs: ["재벌 2세", "비서"] }, { label: "원피스", note: "허리선이 있는 단색 원피스" }, { label: "코트와 터틀넥", note: "긴 코트, 터틀넥 니트", jobs: ["작가"] }, { label: "무대 의상", note: "장식이 있는 재킷", jobs: ["아이돌"] }],
    props: ["꽃다발", "손목시계", "목걸이", "머플러", "책", "반지"] },
  { label: "학원", jobs: ["고등학생", "학생회장", "전학생", "운동부", "밴드부", "교사", "보건 교사"],
    outfits: [{ label: "교복", note: "재킷, 셔츠, 넥타이", jobs: ["고등학생", "학생회장", "전학생"] }, { label: "체육복", note: "줄무늬 저지 상하의", jobs: ["운동부"] }, { label: "교복과 후드 집업", note: "교복 위 후드 집업", jobs: ["밴드부"] }, { label: "교사 차림", note: "카디건과 셔츠", jobs: ["교사", "보건 교사"] }],
    props: ["책가방", "헤드폰", "명찰", "완장", "공책", "기타 가방"] },
  { label: "오피스", jobs: ["신입 사원", "대리", "팀장", "대표", "디자이너", "개발자", "인턴"],
    outfits: [{ label: "정장 수트", note: "어두운 재킷과 타이", jobs: ["팀장", "대표"] }, { label: "셔츠와 슬랙스", note: "걷은 소매, 단정한 구두", jobs: ["신입 사원", "대리", "인턴"] }, { label: "니트와 치마", note: "가벼운 출근 차림" }, { label: "캐주얼 출근복", note: "맨투맨과 운동화", jobs: ["디자이너", "개발자"] }],
    props: ["사원증", "노트북 가방", "안경", "텀블러", "손목시계", "서류철"] },
  { label: "판타지", jobs: ["기사", "마법사", "궁수", "성직자", "도적", "용병", "왕족", "연금술사", "상인"],
    outfits: [{ label: "판금 갑옷", note: "은빛 전신 갑옷", jobs: ["기사", "용병"] }, { label: "가죽 경갑", note: "가죽 갑옷과 벨트", jobs: ["궁수", "도적"] }, { label: "마법사 로브", note: "문양이 있는 긴 로브", jobs: ["마법사", "성직자", "연금술사"] }, { label: "귀족 예복", note: "금장식이 있는 예복", jobs: ["왕족"] }, { label: "여행자 차림", note: "두꺼운 망토와 부츠", jobs: ["상인"] }],
    props: ["장검", "방패", "망토", "지팡이", "활", "물약", "왕관"] },
  { label: "무협", jobs: ["검객", "문파 제자", "장로", "살수", "의원", "떠돌이 무사", "객잔 주인"],
    outfits: [{ label: "무복", note: "움직이기 편한 도복", jobs: ["검객", "문파 제자", "떠돌이 무사"] }, { label: "비단 장포", note: "소매가 넓은 긴 겉옷", jobs: ["장로"] }, { label: "야행복", note: "검은 옷과 복면", jobs: ["살수"] }, { label: "평민 한푸", note: "수수한 천 옷", jobs: ["의원", "객잔 주인"] }],
    props: ["장검", "부채", "삿갓", "술병", "옥패", "피리"] },
  { label: "액션·느와르", jobs: ["형사", "킬러", "조직원", "경호원", "해결사", "군인", "해커"],
    outfits: [{ label: "검은 정장", note: "검은 셔츠와 정장", jobs: ["조직원", "경호원", "킬러"] }, { label: "가죽 재킷", note: "낡은 가죽 재킷", jobs: ["형사", "해결사"] }, { label: "전술복", note: "조끼와 카고 바지", jobs: ["군인"] }, { label: "후드와 야상", note: "얼굴을 가리는 후드", jobs: ["해커"] }],
    props: ["선글라스", "가죽 장갑", "무전기", "배지", "붕대", "서류 가방"] },
  { label: "SF", jobs: ["우주 비행사", "안드로이드", "과학자", "파일럿", "현상금 사냥꾼", "정비사", "함장"],
    outfits: [{ label: "우주복", note: "흰색 여압복", jobs: ["우주 비행사", "파일럿"] }, { label: "슈트", note: "빛나는 선이 있는 전신 슈트", jobs: ["안드로이드"] }, { label: "연구복", note: "긴 흰 가운", jobs: ["과학자"] }, { label: "제복", note: "견장이 있는 함선 제복", jobs: ["함장"] }, { label: "작업복", note: "공구가 달린 점프슈트", jobs: ["정비사", "현상금 사냥꾼"] }],
    props: ["헬멧", "고글", "기계 팔", "단말기", "작은 드론", "공구 벨트"] },
  { label: "공포·스릴러", jobs: ["퇴마사", "탐정", "기자", "목격자", "의사", "무당", "저택 주인"],
    outfits: [{ label: "트렌치코트", note: "깃을 세운 긴 코트", jobs: ["탐정", "기자"] }, { label: "검은 사제복", note: "목깃이 있는 긴 옷", jobs: ["퇴마사"] }, { label: "낡은 셔츠", note: "구겨지고 해진 셔츠", jobs: ["목격자"] }, { label: "고풍스러운 드레스", note: "어두운 레이스 드레스", jobs: ["저택 주인"] }, { label: "한복", note: "색이 강한 한복", jobs: ["무당"] }],
    props: ["손전등", "카메라", "부적", "수첩", "십자가", "붕대"] },
  { label: "스포츠", jobs: ["축구 선수", "농구 선수", "야구 선수", "수영 선수", "격투기 선수", "육상 선수", "코치"],
    outfits: [{ label: "유니폼", note: "번호가 있는 경기복", jobs: ["축구 선수", "농구 선수", "야구 선수"] }, { label: "트레이닝복", note: "저지 상하의", jobs: ["코치", "육상 선수"] }, { label: "전신 수영복", note: "긴 경기용 수영복", jobs: ["수영 선수"] }, { label: "도복", note: "흰 도복과 띠", jobs: ["격투기 선수"] }],
    props: ["공", "손목 보호대", "헤어밴드", "수건", "호루라기", "물병"] },
];

export const HAIR_COLORS = { 검정: "#1d1b20", 갈색: "#4b3024", 금발: "#c39b5b", 은색: "#c4c4d2", 빨강: "#a12f33", 분홍: "#dc9aae", 파랑: "#344f94", 초록: "#4f8259" } as const;

export type Group = { key: CreationKey; label: string; multi?: boolean; hint?: string };
export const GROUPS: Record<CreationKey, Group> = {
  gender: { key: "gender", label: "성별" }, age: { key: "age", label: "연령대" }, build: { key: "build", label: "체형" }, height: { key: "height", label: "키" },
  genre: { key: "genre", label: "장르" }, job: { key: "job", label: "직업" },
  hair: { key: "hair", label: "머리 길이" }, hairColor: { key: "hairColor", label: "머리색" }, face: { key: "face", label: "얼굴 특징", multi: true, hint: "여러 개 고를 수 있어요" },
  outfit: { key: "outfit", label: "의상" }, props: { key: "props", label: "소품·특징", multi: true, hint: "여러 개 고를 수 있어요" },
  mood: { key: "mood", label: "성격·분위기", multi: true, hint: "표정과 자세에 반영돼요" },
};
const FIXED: Partial<Record<CreationKey, string[]>> = {
  gender: ["여성", "남성", "중성적"],
  age: ["어린이", "10대", "20대", "30대", "중년", "노년"],
  build: ["마름", "보통", "탄탄함", "근육질", "통통함"],
  height: ["작음", "보통", "큼"],
  genre: GENRES.map(({ label }) => label),
  hair: ["아주 짧음", "짧음", "단발", "어깨까지", "긺", "묶은 머리"],
  hairColor: Object.keys(HAIR_COLORS),
  face: ["안경", "주근깨", "흉터", "눈물점", "날카로운 눈매", "처진 눈매", "수염"],
  mood: ["차가운", "다정한", "밝은", "나른한", "진지한", "장난스러운", "수줍은", "당당한"],
};

export const STEPS: { label: string; title: string; hint: string; groups: CreationKey[] }[] = [
  { label: "기본", title: "어떤 사람인가요?", hint: "누르기만 하면 돼요. 목록에 없으면 ‘기타’로 직접 적을 수 있어요.", groups: ["gender", "age", "build", "height"] },
  { label: "장르·직업", title: "어떤 이야기에 나오나요?", hint: "장르를 고르면 직업과 옷 제안이 그 장르에 맞게 바뀌어요.", groups: ["genre", "job"] },
  { label: "외모·그림체", title: "어떻게 생겼나요?", hint: "머리와 얼굴을 골라 주세요.", groups: ["hair", "hairColor", "face"] },
  { label: "의상·소품", title: "무엇을 입고 있나요?", hint: "고른 장르와 직업에 어울리는 옷을 먼저 보여 드려요.", groups: ["outfit", "props"] },
  { label: "마무리", title: "마지막으로 이름을 지어 주세요", hint: "직접 쓰는 칸은 이름과 추가 설명 둘뿐이에요.", groups: ["mood"] },
];

const genreOf = (creation: Creation) => GENRES.find(({ label }) => label === creation[GROUPS.genre.key]?.picks[0]);
const unique = <T,>(items: T[], id: (item: T) => string) => [...new Map(items.map((item) => [id(item), item])).values()];

/** Outfits for the genre, the ones that suit the job first. `all` adds every other genre's. */
export function outfitOptions(creation: Creation, all = false): Outfit[] {
  const genre = genreOf(creation);
  const job = creation.job?.picks[0];
  const suits = (outfit: Outfit) => Number(!!job && !!outfit.jobs?.includes(job));
  const own = [...(genre?.outfits ?? [])].sort((a, b) => suits(b) - suits(a));
  return all || !genre ? unique([...own, ...GENRES.flatMap(({ outfits }) => outfits)], ({ label }) => label) : own;
}
export function optionsOf(key: CreationKey, creation: Creation, all = false): string[] {
  if (key === "outfit") return outfitOptions(creation, all).map(({ label }) => label);
  if (key !== "job" && key !== "props") return FIXED[key] ?? [];
  const genre = genreOf(creation);
  const everything = all || !genre;
  const list = unique([...(genre?.[key === "job" ? "jobs" : "props"] ?? []), ...(everything ? GENRES.flatMap((item) => item[key === "job" ? "jobs" : "props"]) : [])], (item) => item);
  return key === "job" ? [...list, "직업 없음"] : list;
}

const EMPTY: CreationChoice = { picks: [], custom: [] };
export const choiceOf = (creation: Creation, key: CreationKey) => creation[key] ?? EMPTY;
export const valuesOf = (creation: Creation, key: CreationKey) => [...choiceOf(creation, key).picks, ...choiceOf(creation, key).custom];

function put(creation: Creation, key: CreationKey, choice: CreationChoice): Creation {
  const next = { ...creation, [key]: choice };
  // The detail belongs to a pick; without one it would describe nothing.
  if (!choice.picks.length && !choice.custom.length) delete next[key];
  return next;
}
/** A new genre brings its own jobs, clothes and props: listed picks go, typed ones stay. */
function clearGenrePicks(creation: Creation): Creation {
  return (["job", "outfit", "props"] as const).reduce((next, key) => {
    const choice = next[key];
    // Without a listed pick nothing changes: the detail describes the typed value.
    return choice?.picks.length ? put(next, key, { picks: [], custom: choice.custom }) : next;
  }, creation);
}
export function toggle(creation: Creation, key: CreationKey, value: string): Creation {
  const choice = choiceOf(creation, key);
  const on = choice.picks.includes(value);
  const next = GROUPS[key].multi
    ? put(creation, key, { ...choice, picks: on ? choice.picks.filter((item) => item !== value) : [...choice.picks, value] })
    : put(creation, key, { ...choice, picks: on ? [] : [value], custom: [] });
  return key === "genre" ? clearGenrePicks(next) : next;
}
/** Adds a typed value, replaces `previous`, or removes it when the new text is empty. */
export function setCustom(creation: Creation, key: CreationKey, text: string, previous?: string): Creation {
  const value = text.replace(/\s+/g, " ").trim().slice(0, CUSTOM_MAX);
  const choice = choiceOf(creation, key);
  if (!value && previous === undefined) return creation;
  const multi = GROUPS[key].multi;
  const kept = multi ? choice.custom.filter((item) => item !== previous && item !== value) : [];
  const next = put(creation, key, { ...choice, picks: multi || !value ? choice.picks : [], custom: value ? [...kept, value].slice(-10) : kept });
  return key === "genre" && value !== previous ? clearGenrePicks(next) : next;
}
export const setDetail = (creation: Creation, key: CreationKey, detail: string): Creation =>
  creation[key] ? { ...creation, [key]: { ...creation[key], detail: detail.slice(0, DETAIL_MAX) } } : creation;

/** What still has to be chosen on a step, or null when the next one may open. */
export function missingOn(step: number, creation: Creation, name: string, outfitImages: number): string | null {
  const has = (key: CreationKey) => valuesOf(creation, key).length > 0;
  if (step === 0 && !(has("gender") && has("age"))) return "성별과 연령대를 골라 주세요.";
  if (step === 1 && !has("genre")) return "장르를 골라 주세요.";
  if (step === 2 && !has("hair")) return "머리 길이를 골라 주세요.";
  if (step === 3 && !has("outfit") && !outfitImages) return "의상을 하나 고르거나 옷 이미지를 넣어 주세요.";
  if (step === 4 && !name.trim()) return "이름을 입력해 주세요.";
  return null;
}

function described(creation: Creation, key: CreationKey): string {
  const names = valuesOf(creation, key).map((value) => {
    const note = key === "outfit" ? GENRES.flatMap(({ outfits }) => outfits).find(({ label }) => label === value)?.note : undefined;
    return note ? `${value} (${note})` : value;
  }).join(", ");
  const detail = creation[key]?.detail?.trim();
  return names && detail ? `${names} — ${detail}` : names;
}

/** The choices as the character's usual description, which later pose generations read. */
export function creationMeta(creation: Creation, note = ""): CharacterMeta {
  const text = (key: CreationKey) => valuesOf(creation, key).join(", ");
  const gender = valuesOf(creation, "gender")[0];
  const build = ({ 마름: "slim", 탄탄함: "athletic", 근육질: "muscular", 통통함: "plump" } as const)[text("build") as "마름"];
  const notes = [described(creation, "build"), text("height") && `키 ${described(creation, "height")}`].filter(Boolean).join(", ");
  const outfit = [described(creation, "outfit"), described(creation, "props")].filter(Boolean).join(" / ").slice(0, 500);
  const extra = note.trim().slice(0, NOTE_MAX);
  return {
    mainConcept: ["genre", "job", "age", "gender"].map((key) => text(key as CreationKey)).filter(Boolean).join(" · ").slice(0, 300) || "새 캐릭터",
    ...(gender ? { gender: ({ 여성: "female", 남성: "male", 중성적: "nonbinary" } as const)[gender as "여성"] ?? "other" } : {}),
    proportions: { ...(build ? { build } : {}), ...(notes ? { buildNotes: notes.slice(0, 500) } : {}) },
    ...(outfit ? { outfit } : {}),
    tags: [...new Set([...valuesOf(creation, "genre"), ...valuesOf(creation, "mood")])].slice(0, 20),
    creation,
    ...(extra ? { creationNote: extra } : {}),
  };
}

const PROMPT_LABELS: Record<CreationKey, string> = {
  gender: "Gender", age: "Age", build: "Build", height: "Height", genre: "Story genre", job: "Occupation", hair: "Hair length",
  hairColor: "Hair color", face: "Facial features", outfit: "Outfit", props: "Props and accessories", mood: "Personality shown in the expression and stance",
};
/** One line per chosen item, each with the detail written under it. */
export const creationLines = (meta: CharacterMeta): string[] => [
  ...(Object.keys(GROUPS) as CreationKey[]).flatMap((key) => { const text = described(meta.creation ?? {}, key); return text ? [`${PROMPT_LABELS[key]}: ${text}.`] : []; }),
  ...(meta.creationNote ? [`Additional details: ${meta.creationNote}`] : []),
];
