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
- `play.html`: sân thử chiêu. WASD di chuyển, Shift chạy, Space nhảy, J/click mở combo "Nhịp Nhật Thực", phím 1–4 tung riêng từng chiêu, T chậm ¼.
  - Combo 1→2→3→4: bấm J khi viền đao loé vàng (đúng nhịp, có đệm 0,12 s) để nối chiêu. Đúng nhịp: bớt 40% thời gian vung, hiệu ứng mạnh hơn và đặt 1 dấu Án Tử (tối đa 3).
  - Chiêu 4 ở cuối chuỗi đúng nhịp, hoặc trúng mục tiêu đủ 3 dấu, thành Nhật Thực Toàn Phần: +65% sát thương, hồi chiêu −2 s.
  - Thông số chiêu nằm ở `viewer/skills_config.json` (theo bộ `docs/executioner-vfx/`); khoảng cách trong spec nhân `world_scale` 0,5 cho vừa nhân vật chibi. Hiệu ứng nằm ở `viewer/vfx-eclipse.js`.

## Thư mục

- `viewer/`: trang web, model (JSON), âm thanh (`sfx/`), flipbook lửa và khói (`tex/`).
- `tools/characters/`: dọn mesh, rig và skin cho Đao Phủ.
- `tools/weapons/`: dựng và chiếu texture thanh đao.
- `tools/vfx/fluid.py`: bộ giải chất lỏng 2D, bake flipbook lửa và khói.
- `docs/`: model GLB gốc, ảnh tham chiếu, video demo combo.
