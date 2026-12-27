/** SHA-256 of public/examples/*.jpg. Replace the hash when an example image changes (scripts/test-character-limit.cjs). */
const EXAMPLE_SHA256: readonly string[] = [
  "579b502b2eab34e094ecb0e181719afc3f251adeee4abb66f2afe466fd2865dd", // haru
  "47e37ff57f4990663314b6a2140a85426c66fbae0b05ea278ea34f064ca50cd8", // kai
  "42937ac26fa99f0e7ecc5041fd5f7e910166b1c8ab5d4f55f158741c54373fa6", // ria
];

/** Whether the file is one of ours, judged by its bytes; the name and tags come from the browser. */
export async function isExampleImage(file: File): Promise<boolean> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return EXAMPLE_SHA256.includes(Buffer.from(digest).toString("hex"));
}
