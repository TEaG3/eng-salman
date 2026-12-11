// Client-only entry point for the on-device background remover.
// This file is served as a static asset and is deliberately not imported by
// Next's server graph, keeping ONNX Runtime WASM out of the Cloudflare Worker.
import { removeBackground } from "https://esm.sh/@imgly/background-removal@1.7.0?bundle&target=es2022";

window.__midadRemoveBackground = removeBackground;
