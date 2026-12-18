# Prompt Bàn Giao Cho Opus 5.5

Copy nguyên đoạn prompt bên dưới và gửi kèm **toàn bộ thư mục này** (gồm `VFX_AND_COMBO_SPEC.md`, `skills_config.json`, và 5 ảnh trong `assets/`) cho Opus:

---

```markdown
Tôi muốn nâng cấp hệ thống chiến đấu và VFX cho nhân vật **Đao Phủ (ECLIPSE)** trong project *Sân thử chiêu* hiện tại.

Hãy đọc kỹ toàn bộ tài liệu đính kèm trong thư mục `eclipse_executioner_vfx_pack/`:
1. `VFX_AND_COMBO_SPEC.md`: Phân tích visual DNA, chi tiết 4 kỹ năng VFX và state machine combo.
2. `skills_config.json`: Toàn bộ thông số chuẩn (bảng màu hex, timing, rhythm window, hitbox, hitstop, camera shake, VFX layers).
3. Thư mục `assets/`: 4 ảnh concept VFX cho từng chiêu (`skill1` đến `skill4`) và ảnh reference sân đấu (`reference_character_arena.png`).

### Yêu cầu triển khai:
1. **Inspect codebase hiện tại trước** để xác định framework (Three.js / R3F / WebGL / Engine), cấu trúc animation nhân vật, hệ thống input (`J`/chuột và `1-4`), và biến `timeScale` (nút Chậm ¼ `T`).
2. **Xây dựng Module VFX cho đủ 4 kỹ năng** bám sát màu sắc (`#B81D24`, `#120A0E`, `#FFB347`, `#FF5E00`) và hình khối trong 4 ảnh concept bằng **procedural geometry + custom shader / additive particles** (không phụ thuộc texture ngoài, giữ mượt 60fps).
3. **Đồng bộ hoàn toàn với Slow-Motion (`Chậm ¼`)**: Mọi shader `uTime`, particle velocity, decal fade, hitstop và camera shake phải scale theo `timeScale`.
4. **Cài đặt Hệ thống Combo "Nhịp Nhật Thực" (`1 → 2 → 3 → 4`)**:
   - Hỗ trợ bấm `J`/chuột đúng nhịp trong `rhythm_window` để cắt 40% windup, lóe tín hiệu vàng Nhật Thực, tăng cường độ VFX và tích Dấu Ấn (tối đa 3 tầng).
   - Hỗ trợ bấm `1-4` để test từng chiêu riêng lẻ (chiêu 4 hồi 8s).
   - Khi tung Chiêu 4 ở cuối chuỗi combo (hoặc đủ 3 Dấu Ấn), kích hoạt biến thể VFX **Nhật Thực Toàn Phần** (thêm các tia chém đỏ-vàng đan chéo toàn sân) và giảm 2s hồi chiêu.
5. **Tạo thêm Dummy/Target giả lập** (nếu sân thử chưa có) để hiển thị rõ số tầng Dấu Ấn Nhật Thực, lực hút của Chiêu 2, choáng của Chiêu 3 và kích nổ của Chiêu 4.

Trước khi viết code, hãy tóm tắt ngắn gọn kế hoạch kiến trúc file bạn sẽ tạo/chỉnh sửa trong repo của tôi.
```
