import { readFileSync } from "node:fs";
import { detectFaces } from "../src/lib/flow2/face-detection";
async function main() {
  const raw = readFileSync(".data/storage/orders/verify-yunet/full/r1/raw-page-1.png");
  const faces = await detectFaces(raw, { scoreThreshold: 0.25 });
  console.log(JSON.stringify(faces));
}
main().catch(console.error);
