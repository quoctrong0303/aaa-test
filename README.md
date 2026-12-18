# Eclipse: prototype Đao Phủ

Bản thử model và bộ chiêu của nhân vật Đao Phủ, chạy trên trình duyệt (Three.js, WebGL2, GLSL). Game chính tạm gác lại, cho tới khi bộ chiêu và model hoàn chỉnh.

Bản online: https://quoctrong0303.github.io/aaa-test/

## Chạy ở máy

```bash
npm start
```

Rồi mở http://localhost:5173/.

## Các trang (`viewer/`)

- `index.html`: xem 360° thanh bảo đao và Đao Phủ, mở được file `.glb` của bạn.
- `combo.html`: combo chiêu dựng sẵn.
- `play.html`: sân thử chiêu. WASD di chuyển, Shift chạy, Space nhảy, J đánh thường, phím 1–4 tung chiêu.

## Thư mục

- `viewer/`: trang web, model (JSON), âm thanh (`sfx/`), flipbook lửa và khói (`tex/`).
- `tools/characters/`: dọn mesh, rig và skin cho Đao Phủ.
- `tools/weapons/`: dựng và chiếu texture thanh đao.
- `tools/vfx/fluid.py`: bộ giải chất lỏng 2D, bake flipbook lửa và khói.
- `docs/`: model GLB gốc, ảnh tham chiếu, video demo combo.
