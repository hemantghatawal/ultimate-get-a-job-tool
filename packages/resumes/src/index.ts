import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  validatedFacts,
  type Match,
  type Profile,
} from "../../domain/src/index";
export async function renderResume(
  profile: Profile,
  match: Match,
  directory: string,
) {
  const facts = validatedFacts(match, profile);
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let page = doc.addPage([595.28, 841.89]);
  let y = 790;
  const lines: string[] = [];
  function draw(text: string, size = 10, strong = false) {
    const face = strong ? bold : font;
    const words = text.split(/\s+/);
    let line = "";
    const flush = () => {
      if (y < 55) {
        page = doc.addPage([595.28, 841.89]);
        y = 790;
      }
      page.drawText(line, {
        x: 48,
        y,
        size,
        font: face,
        color: rgb(0.12, 0.15, 0.18),
      });
      lines.push(line);
      y -= size * 1.55;
    };
    for (const word of words) {
      try {
        face.encodeText(word);
      } catch {
        throw Error(
          "Resume contains characters unsupported by the current PDF font; choose a Unicode font before applying",
        );
      }
      if (face.widthOfTextAtSize(word, size) > 499)
        throw Error("Unbreakable resume text exceeds page width");
      if (face.widthOfTextAtSize(`${line} ${word}`, size) > 499) {
        flush();
        line = word;
      } else line = line ? `${line} ${word}` : word;
    }
    if (line) flush();
  }
  draw(profile.name, 23, true);
  draw(`${profile.email} | ${profile.phone}`, 10);
  y -= 22;
  draw("RELEVANT EXPERIENCE & ACHIEVEMENTS", 11, true);
  y -= 10;
  for (const f of facts) {
    draw(f.text);
    y -= 12;
  }
  // Preserve the user's verified career history, dates, and education; selection never erases them.
  const selectedTexts=new Set(facts.map(f=>f.text.trim()));
  const background=profile.baseResume.split(/\r?\n/).map(line=>line.trim()).filter(line=>line&&!selectedTexts.has(line)&&![profile.name,profile.email,profile.phone].includes(line));
  if(background.length){y-=12;draw("CAREER BACKGROUND",11,true);y-=10;for(const line of background){draw(line,10);y-=3;}}
  const bytes = await doc.save();
  const hash = createHash("sha256").update(bytes).digest("hex");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const file = path.join(directory, `${hash}.pdf`);
  await writeFile(file, bytes, { mode: 0o600, flag: "wx" }).catch((e) => {
    if (e.code !== "EEXIST") throw e;
  });
  await writeFile(path.join(directory, `${hash}.txt`), lines.join("\n"), {
    mode: 0o600,
  });
  return { file, hash, pages: doc.getPageCount(), text: lines.join("\n") };
}
