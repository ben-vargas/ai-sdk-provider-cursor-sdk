/**
 * Demonstrates live-validated inline image input using a meaningful bundled fixture.
 * Pass an optional local image path as the first CLI argument to inspect your own image instead.
 * Remote image URLs are intentionally excluded until that path is separately live-validated.
 *
 * Prerequisite: set CURSOR_API_KEY. CURSOR_MODEL optionally overrides grok-4.7.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateText } from 'ai';
import { createCursor } from '../src/index.js';

// Raster formats only: Cursor delivers SVG to the model as a file to read, not as an image.
function imageMediaType(path: string): string {
  const types: Record<string, string> = {
    '.gif': 'image/gif',
    '.jpeg': 'image/jpeg',
    '.jpg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
  };
  const mediaType = types[extname(path).toLowerCase()];
  if (!mediaType) throw new Error(`Unsupported image extension: ${extname(path) || '(none)'}`);
  return mediaType;
}

async function main(): Promise<void> {
  const apiKey = process.env.CURSOR_API_KEY;
  if (!apiKey) {
    console.log('Skipping image example: set CURSOR_API_KEY to run it.');
    return;
  }

  const bundledImage = fileURLToPath(new URL('./assets/shape-comparison.png', import.meta.url));
  const imagePath = process.argv[2] ? resolve(process.argv[2]) : bundledImage;
  const workspace = mkdtempSync(join(tmpdir(), 'cursor-image-example-'));
  const provider = createCursor({ apiKey });
  try {
    const result = await generateText({
      model: provider(process.env.CURSOR_MODEL ?? 'grok-4.7', {
        mode: 'plan',
        local: { cwd: workspace },
      }),
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'Answer visually from the image alone without running tools: identify the largest shape in this image, name its color, and compare its size with the other shapes.',
            },
            {
              type: 'file',
              filename: imagePath,
              mediaType: imageMediaType(imagePath),
              data: readFileSync(imagePath),
            },
          ],
        },
      ],
    });

    console.log('Image:', imagePath);
    // Cursor can return several text blocks in one step, such as a note before a tool call.
    // `result.text` joins them with no separator, so join the blocks explicitly for display.
    const text = result.content
      .flatMap((part) => (part.type === 'text' && part.text ? [part.text] : []))
      .join('\n\n');
    console.log('Description:\n', text);
    console.log('Finish reason:', result.finishReason);
    console.log('Usage:', result.usage);
    console.log('Cursor metadata:', result.finalStep.providerMetadata?.cursor);
  } finally {
    await provider.close();
    rmSync(workspace, { recursive: true, force: true });
  }
}

await main();
