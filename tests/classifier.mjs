import assert from 'node:assert/strict'
import { labels, prompts, classify } from '../services/ai/fashionClassifier.js'

// Small deterministic embeddings isolate grouping from ONNX inference.
const image = { normalize: () => ({ data: [1, 0] }) }
const expected = Object.values(labels).flat()
assert.equal(new Set(expected).size, 20)
for (const [description, label] of [
  ...expected.map(label => [label.toLowerCase(), label]),
  ['gloves', 'Other Accessories'], ['scarf', 'Other Accessories'],
  ['collared button down shirt', 'Shirt'], ['knitted beanie hat', 'Hat'],
  ['puffer jacket', 'Down Jacket'], ['tailored suit jacket', 'Blazer']
]) {
  const text = prompts.flatMap(prompt =>
    prompt === 'a product photo of ' + description ? [1, 0] : [0, 1])
  const rows = classify(text, image)
  assert.equal(rows.length, 20)
  assert.equal(rows[0].label, label)
  assert.equal(rows[0].score, 1)
  assert.equal(rows[1].score, 0)
  for (const row of rows) assert.ok(labels[row.category].includes(row.label))
}
assert.throws(() => classify([], image), /維度/)
assert.throws(() => classify(Array(prompts.length * 2).fill(NaN), image), /異常/)
console.log('Classification checks passed')
