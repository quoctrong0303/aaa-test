// Used only in the claude.ai artifact build: that page may not call Hugging Face,
// so the gradio client is left out and generation explains where it does run.
const msg = 'AI generation needs network access to Hugging Face, which this hosted page does not have. Run the studio with "npm run studio" (or host it yourself) to generate; opening, rigging and using GLB files works here.';
export const Client = { connect() { throw new Error(msg); } };
export function handle_file(f) { return f; }
