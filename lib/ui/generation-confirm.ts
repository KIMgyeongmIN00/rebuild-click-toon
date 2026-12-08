/**
 * The one question before a new image is requested. Figures outside the output
 * frame are named in the same window, so the user is never asked twice.
 */
export function generationConfirm(outside: number[], figureCount: number) {
  const title = "이미지를 생성하시겠습니까?";
  if (!outside.length) return { title, confirmLabel: "생성하기" };
  const who = figureCount > 1 ? `${outside.map((i) => `${i + 1}번`).join(", ")} 인물` : "인물";
  return {
    title,
    description: `${who}이 출력 프레임 밖에 있어요. 프레임 밖에 있는 인물은 이미지에 나오지 않거나 일부만 나올 수 있어요.`,
    confirmLabel: "이대로 생성",
    cancelLabel: "구도 다시 잡기",
  };
}
