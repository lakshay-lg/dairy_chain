# MPP package artwork

`cow-milk-package.png` is the runtime label source for every horizontal milk
pack produced by the MPP interior workflow.

Replace that PNG while keeping the same filename, then reload the app. The dev
server sends assets with `Cache-Control: no-store`, so the updated artwork is
loaded on the next scene entry/reload without rebuilding the GLB.
