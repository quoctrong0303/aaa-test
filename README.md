# Eclipse

Game khám phá 3D chạy trên trình duyệt (Three.js + WebGL2 + GLSL), kèm sân thử chiêu nhân vật Đao Phủ.

## Chạy

```bash
npm install
npm run dev
```

- `index.html`: game chính (khu bể bơi bỏ hoang, 5 vật cần tìm, golem, phép nguyên tố, biến hình bay).
- `studio.html`: trang dựng và xem nhân vật.
- `viewer/`: trang tĩnh, mở bằng một server bất kỳ (ví dụ `python3 -m http.server` trong thư mục `viewer`).
  - `index.html`: xem 360° thanh bảo đao và Đao Phủ.
  - `combo.html`: combo chiêu dựng sẵn.
  - `play.html`: sân thử chiêu (WASD, Shift chạy, Space nhảy, J đánh thường, 1–4 chiêu).

## Điều khiển game chính

WASD di chuyển · chuột xoay camera · Shift chạy · Space nhảy · F đèn pin · E tương tác · Q phép · V đổi góc nhìn · ESC nhả chuột.

## Cấu trúc

- `src/`: mã game (render, hậu kỳ, nước, vật liệu, người chơi, kẻ thù, âm thanh, phá hủy).
- `public/`: tài nguyên tải lúc chạy.
- `viewer/`: sân thử chiêu và trang xem model (`play.js` chứa dáng đi thủ tục, chiêu, VFX, lửa darkness, dấu chân).
- `tools/`: script dựng model, rig, bake VFX (`tools/vfx/fluid.py` là bộ giải chất lỏng 2D bake flipbook lửa và khói).
- `docs/`: ảnh concept, model GLB và ghi chú thiết kế.
