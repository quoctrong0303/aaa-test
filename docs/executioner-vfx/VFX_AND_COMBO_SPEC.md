# ECLIPSE — Đao Phủ (Executioner) VFX & Rhythm Combo Spec

Tài liệu thiết kế kỹ thuật bộ **4 kỹ năng VFX** và hệ thống **Combo Nhịp Nhật Thực (Rhythm Chain)** cho nhân vật **Đao Phủ** trong prototype *ECLIPSE - Sân thử chiêu*.

> **Reference nhân vật & đấu trường:**
> ![Character & Arena Reference](./assets/reference_character_arena.png)

---

## 1. Visual DNA & Bảng màu VFX (Color Hierarchy)

Nhân vật có tỷ lệ chibi, áo choàng mũ trùm đỏ thẫm viền đinh tán kim loại, chiến đấu trên sàn đá lục giác tối màu với các trụ rune xanh ngọc (`#2DE2E6`). Để VFX sắc nét (high readability) và không bị chìm nền:

| Vai trò màu | Mã Hex | Ứng dụng trong VFX |
| :--- | :--- | :--- |
| **Crimson Core** | `#B81D24` | Thân vệt chém, vòng xoáy năng lượng, tia chém kết liễu |
| **Blood Dark** | `#5A0A10` | Lớp chuyển tiếp (gradient mid-tone) tăng chiều sâu khối |
| **Shadow Void** | `#120A0E` | Khói hắc ám đuôi vệt chém, lõi cầu đen của Chiêu 4 |
| **Eclipse Gold (Highlight)** | `#FFB347` | Mép chém sắc lẹm (leading edge), hào quang nhật thực, tín hiệu đúng nhịp combo |
| **Molten Orange** | `#FF5E00` | Vết nứt sàn dung nham, tàn lửa (embers) |
| **Hot Core** | `#FFF3D6` | Tâm lóe sáng lúc va chạm (impact flash) |

**Nguyên tắc dựng VFX cho Prototype (60fps-first):**
- Ưu tiên **Procedural Mesh** (arc ribbons, torus rings, planes, sphere) kết hợp **Custom Shader** (UV-scrolling procedural noise + Fresnel rim + Additive blending).
- Dùng **InstancedMesh** hoặc GPU-friendly particle pool cho tia lửa (embers) và mảnh đá vỡ (debris).
- Hỗ trợ hoàn hảo tính năng debug sẵn có trên UI: **Chậm ¼ (`T`)** — toàn bộ thời gian VFX, shader `uTime`, particle physics và camera shake phải nhân theo `deltaTime * timeScale`.

---

## 2. Chi tiết 4 Kỹ năng & Concept Visual

### Skill 1: Nguyệt Trảm (*Crescent Cleave*) — Opener
![Skill 1 - Crescent Cleave](./assets/skill1_crescent_cleave.png)

- **Khớp Icon UI:** Biểu tượng 1 (Trăng khuyết).
- **Vai trò:** Đòn mở chuỗi nhanh, gắn **1 tầng Dấu Ấn Nhật Thực**.
- **Timing:** `Windup 0.18s` → `Active 0.14s` → `Recovery 0.36s` | **Rhythm Window:** `0.32s – 0.56s`.
- **Hitbox:** Hình quạt (Cone) `180°`, bán kính `3.2m`.
- **Cấu trúc VFX:**
  1. **Slash Ribbon:** Mesh vòng cung phẳng hơi nghiêng, shader cuộn UV dọc theo chiều chém với alpha dissolve ở đuôi.
  2. **Leading Edge:** Viền ngoài additive `#FFB347` → `#FFF3D6` tạo độ sắc.
  3. **Shadow Trail & Embers:** Dải khói đen `#120A0E` bám mép trong + 15–20 hạt tia lửa bắn theo phương tiếp tuyến.
- **Game Feel:** Hitstop `35ms`, rung camera nhẹ (`0.18`).

---

### Skill 2: Huyết Toàn (*Crimson Vortex*) — Pull / Multi-Hit
![Skill 2 - Crimson Vortex](./assets/skill2_crimson_vortex.png)

- **Khớp Icon UI:** Biểu tượng 2 (Xoắn ốc).
- **Vai trò:** Xoay 360° gom mục tiêu vào tâm, đánh 3 tick, gắn thêm **1 tầng Dấu Ấn**.
- **Timing:** `Windup 0.16s` → `Active 0.42s` → `Recovery 0.34s` | **Rhythm Window:** `0.58s – 0.84s`.
- **Hitbox:** Hình tròn `360°`, bán kính `3.5m` (tăng lên `4.4m` nếu nối nhịp chuẩn từ Skill 1), lực hút hướng tâm `4.5`.
- **Cấu trúc VFX:**
  1. **Twin Spirals:** 2–3 lớp ribbon hình xuyến (torus/cylinder mở) xoay tốc độ cao quanh trục Y của nhân vật.
  2. **Inward Particles:** Hạt lửa và bụi xoáy theo quỹ đạo xoắn ốc hút về tâm (radial velocity âm + tangential velocity).
  3. **Shadow Mist:** Vòng khói tối sát mặt sàn đá lục giác.
- **Game Feel:** Hitstop `20ms` mỗi tick, rung camera liên tục nhẹ (`0.15` trong `0.35s`).

---

### Skill 3: Phán Quyết Trầm Trọng (*Executioner's Slam*) — Heavy CC / Shatter
![Skill 3 - Executioner's Slam](./assets/skill3_executioners_slam.png)

- **Khớp Icon UI:** Biểu tượng 3 (Bổ dọc / Đập sàn).
- **Vai trò:** Cú bổ dọc uy lực từ trên cao, gây choáng/hất tung nhẹ, nâng lên **3 tầng Dấu Ấn (Án Tử)**.
- **Timing:** `Windup 0.34s` → `Active 0.16s` → `Recovery 0.46s` | **Rhythm Window:** `0.52s – 0.86s`.
- **Hitbox:** Hình tròn bán kính `3.0m` đặt lệch phía trước nhân vật `1.8m`.
- **Cấu trúc VFX:**
  1. **Vertical Cleave:** Vệt chém dọc từ đỉnh đầu xuống điểm chạm sàn.
  2. **Shockwave Ring:** Vòng sóng xung kích additive nở nhanh từ tâm va chạm (ease-out).
  3. **Molten Ground Cracks:** Decal/plane nứt vỡ bám sàn với emissive mask lan từ tâm ra ngoài (`#FF5E00` → `#FFB347`), tắt dần trong `1.8s`.
  4. **Rock Debris & Sparks:** 6–10 khối đá đa giác nhỏ (instanced) bật lên theo trọng lực + cột tia lửa phụt thẳng lên trời.
- **Game Feel:** Hitstop mạnh `75ms` ngay frame chạm sàn, rung camera mạnh (`0.55` trong `0.25s`).

---

### Skill 4: Nhật Thực Đoạn Hồn (*Eclipse Execution*) — Ultimate Finisher (CD 8s)
![Skill 4 - Eclipse Execution](./assets/skill4_eclipse_execution.png)

- **Khớp Icon UI:** Biểu tượng 4 (Bùng nổ 8 tia).
- **Vai trò:** Chiêu kết liễu AoE lớn (hồi `8.0s`), kích nổ toàn bộ Dấu Ấn Nhật Thực.
- **Timing:** `Windup 0.28s` → `Compression 0.25s` → `Detonation 0.35s` → `Recovery 0.55s`.
- **Hitbox:** Hình tròn quanh thân, bán kính `6.5m`.
- **Cấu trúc VFX (2 Pha rõ rệt):**
  1. **Pha 1 — Nén Nhật Thực (`0.25s`):** Quả cầu đen tuyền (`#050204`) ở tâm với shader **Fresnel Rim vàng rực** (`#FFB347`), hút ánh sáng và hạt lửa vào trong + tối nhẹ viền màn hình (vignette).
  2. **Pha 2 — Bùng Nổ Đoạn Hồn (`0.35s`):**
     - Vòng hào quang Nhật Thực (corona ring) vàng lửa bùng rộng khắp sàn.
     - Vòng sóng đỏ thẫm lan tỏa theo sau.
     - **Nếu kích hoạt ở trạng thái Nhật Thực Toàn Phần (đủ 3 Ấn):** Xuất hiện thêm **8–12 tia chém đỏ–vàng sắc lẹm đan chéo toàn sân đấu**, gây `+65%` sát thương kết liễu và hoàn lại `2.0s` hồi chiêu.
- **Game Feel:** Hitstop `110ms` khi nổ, camera shake cực mạnh (`0.85` trong `0.45s`), lóe flash sáng nhẹ 1–2 frame.

---

## 3. Hệ thống State Machine & Combo "Nhịp Nhật Thực"

```text
[IDLE / MOVE]
     │  (Press J / LeftClick / 1)
     ▼
[SKILL 1: Nguyệt Trảm] ──(Miss rhythm / timeout)──▶ [IDLE]
     │  (Press J inside Rhythm Window -> Cut 40% Windup + Gold Flash)
     ▼
[SKILL 2: Huyết Toàn]  ──(Miss rhythm / timeout)──▶ [IDLE]
     │  (Press J inside Rhythm Window -> +25% Pull Radius + Gold Flash)
     ▼
[SKILL 3: Phán Quyết]  ──(Miss rhythm / timeout)──▶ [IDLE]
     │  (Press J inside Rhythm Window + Skill 4 ready)
     ▼
[SKILL 4: Nhật Thực Đoạn Hồn (TOÀN PHẦN)] ──▶ [IDLE] (CD 6s thay vì 8s)
```

### Quy tắc Input & Buffer
1. **Input Buffering (`0.12s`):** Nếu người chơi bấm `J`/chuột sớm tối đa `120ms` trước khi mở Rhythm Window, hệ thống tự lưu buffer và kích hoạt chuẩn nhịp ngay khi cửa sổ mở.
2. **Dấu hiệu trực quan (Visual Cue) cho nhịp combo:** Khi vào Rhythm Window, viền vũ khí/nhân vật lóe sáng vàng `#FFB347` + một vòng tròn nhịp nhỏ nháy sáng trên thanh skill UI.
3. **Tung chiêu độc lập (`1`, `2`, `3`, `4`):** Cho phép test từng chiêu riêng lẻ bất kỳ lúc nào (phục vụ đúng mục đích *Sân thử chiêu*), vẫn tôn trọng hồi chiêu 8s của chiêu 4.
