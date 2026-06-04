pip install ultralytics opencv-python requests
npm init
npm install chart.js dotenv express mongoose pug
npm install -D @types/express @types/node nodemon ts-node typescript

# Luồng xử lý Thị giác máy tính (Computer Vision Pipeline)

Hệ thống thị giác máy tính trong dự án (module `VisionComputer/weed_detection.py`) đảm nhiệm việc nhận diện và theo dõi cỏ dại theo thời gian thực sử dụng mô hình YOLOv8, sau đó đẩy dữ liệu và hình ảnh lên Backend API. Dưới đây là chi tiết toàn bộ luồng xử lý:

## 1. Khởi tạo và Cấu hình (Initialization & Configuration)
- **Nguồn đầu vào (Input Source):** Hệ thống có thể xử lý video từ file cục bộ (MP4, AVI) hoặc luồng trực tiếp (Live Stream/RTSP). Nguồn được xác định thông qua biến môi trường (`VIDEO_PATH`, `STREAM_URL`) hoặc cấu hình trong file `config.py`.
- **Nạp mô hình YOLO:** Mô hình YOLOv8 được nạp từ file trọng số đã huấn luyện (`best.pt`).
- **Các tham số cấu hình chính:**
  - `confidence_threshold`: Ngưỡng độ tin cậy để xác nhận là cỏ dại (mặc định 0.5).
  - `frame_skip`: Bỏ qua khung hình (mặc định 2) giúp giảm tải CPU/GPU, tăng tốc độ xử lý (FPS).
  - `target_size`: Kích thước khung hình khi đưa vào mô hình (mặc định 640x640).
  - `use_tracking`: Bật/tắt chế độ theo dõi đối tượng (Object Tracking).

## 2. Thu nhận và Tiền xử lý khung hình (Frame Acquisition & Pre-processing)
Sử dụng thư viện `OpenCV` để đọc từng khung hình từ luồng video. Mỗi khung hình sẽ trải qua các bước tiền xử lý:
- **Xử lý mất kết nối:** Nếu mất kết nối luồng video, hệ thống tự động tạm dừng 2 giây và kết nối lại luồng video.
- **Lật và xoay hình ảnh (Flip & Rotate):** 
  - Lật ngang (`flip_horizontal`) nếu được yêu cầu.
  - Xoay ảnh sang chế độ phong cảnh (`landscape`) tự động (`rotate="auto"`) hoặc theo góc cố định (`cw`, `ccw`) để đảm bảo ảnh luôn đúng chiều giúp cho kết quả nhận diện chính xác nhất.
- **Tối ưu hiệu năng (Frame Skipping):** Bỏ qua xử lý trên một số khung hình liên tiếp dựa trên tham số `frame_skip` để đảm bảo hệ thống có thể chạy mượt mà theo thời gian thực (Real-time). Đối với các khung hình bị bỏ qua, hệ thống sẽ tiếp tục sử dụng lại kết quả nhận diện của khung hình trước đó để hiển thị.

## 3. Nhận diện và Theo dõi Cỏ dại (Detection & Tracking)
Hệ thống hỗ trợ 2 chế độ xử lý tùy thuộc vào cấu hình `use_tracking`:
- **Chế độ Tracking (Theo dõi - `process_frame_track`):**
  - Sử dụng phương thức `model.track()` của YOLOv8.
  - Dựa vào ID theo dõi (`track_id`) được cấp phát tự động bởi thuật toán tracking, hệ thống ghi nhận các ID độc nhất vào danh sách `unique_weed_ids`. Điều này giúp đếm chính xác tổng số cây cỏ dại đã xuất hiện mà không bị đếm trùng lặp một cây trên nhiều khung hình liên tiếp.
- **Chế độ Detection (Nhận diện thuần - `process_frame_detect`):**
  - Sử dụng phương thức `model()` thông thường.
  - Điều chỉnh kích thước ảnh về `target_size` (640x640) trước khi đưa vào mô hình.
  - Duyệt qua các kết quả trả về (`results.boxes`), lọc theo `class_id` (chỉ lấy các nhãn: 0, 1) và phải thỏa mãn lớn hơn ngưỡng `confidence_threshold`.
  - Tự động quy đổi tọa độ bounding box (khung giới hạn) từ ảnh kích thước 640x640 ngược về kích thước nguyên bản của ảnh.
  - Vẽ bounding box, nhãn (label) và độ tin cậy (confidence) trực tiếp lên ảnh.

## 4. Hiển thị Thông tin (Information Overlay)
Lớp bảng thông tin (Info Panel) được làm mờ với màu đen và vẽ đè lên hình ảnh đầu ra (bằng `cv2.putText` và `cv2.rectangle`) bao gồm các thông số giám sát:
- Trạng thái nhận diện: Báo động "CO DAI!" (màu đỏ) hoặc trạng thái "Binh thuong" (màu xanh).
- Tốc độ xử lý khung hình hiện tại (FPS - Frames Per Second).
- Số lượng cỏ hiện tại được phát hiện trên khung hình (Current detections).
- Tổng số lượng cỏ dại đã được hệ thống phát hiện từ trước đến nay (Total count).
- Trạng thái bộ đếm cảnh báo (ví dụ: Cảnh báo 1/3, nếu đạt 3 sẽ kích hoạt gửi thông báo).

## 5. Xử lý Cảnh báo & Gửi dữ liệu tới Backend (Alerts & Data Synchronization)
Hệ thống giao tiếp với backend để lưu trữ lịch sử, truyền luồng ảnh (stream) và thông báo cảnh báo người dùng qua API.
- **Cơ chế Cảnh báo (Alert Mechanism):**
  - Sử dụng bộ đếm `detection_counter`. Mỗi khi xử lý qua một khung hình và phát hiện thấy cỏ dại, bộ đếm tăng 1. Ngược lại nếu không có, bộ đếm bị đặt về 0.
  - Khi `detection_counter` đạt hoặc vượt qua ngưỡng `required_consecutive_detections` (mặc định 3 khung hình liên tiếp), hệ thống kích hoạt gửi trạng thái cảnh báo khẩn cấp (`alert_sent=True`) tới backend ngay lập tức và reset bộ đếm. Thuật toán này giúp loại bỏ triệt để nhiễu/báo động giả (false positives) do thỉnh thoảng mô hình nhận diện nhầm lóa sáng hoặc vật thể giống cỏ trong 1-2 khung hình đơn lẻ.
- **Đẩy dữ liệu định kỳ (Data Streaming):**
  - Mặc định sau một khoảng chu kỳ `api_stream_interval` (0.15 giây), hệ thống thu thập thông tin và nén khung hình sang chuẩn JPEG với chất lượng thấp (`api_jpeg_quality=55`), tiếp đó mã hóa base64.
  - Payload dạng chuỗi JSON sẽ được xây dựng gồm các trường: `currentWeeds`, `totalWeeds`, `quantity`, `confidence`, thời điểm `detectedAt`, cờ `alertSent` và chuỗi ảnh định dạng base64 `imageBase64`.
  - Gọi request (HTTP POST) bất đồng bộ thông qua Daemon Thread đến Endpoint API `API_STREAM_URL`. Đẩy qua thread giúp hàm xử lý video chính không bị trì hoãn do độ trễ mạng (Network Latency).
- **Chế độ Headless:**
  - Hỗ trợ chạy ngầm dưới nền hoàn toàn (không mở cửa sổ UI hiển thị video cv2) hữu ích khi triển khai module Python dưới dạng một dịch vụ chạy song song với backend.

## 6. Xử lý tại Backend (Backend Architecture & Integration)
Backend Node.js (Express + TypeScript) đóng vai trò trung tâm điều phối, tiếp nhận dữ liệu từ module Computer Vision và cung cấp cho giao diện người dùng.

### 6.1 Quản lý tiến trình (Process Management)
- Backend có khả năng bật/tắt trực tiếp module nhận diện Python thông qua module `child_process.spawn`. 
- Tự động cấu hình các biến môi trường ngầm định (ví dụ `HEADLESS_DEMO=1`, khởi tạo `API_STREAM_URL`) trước khi gọi file script Python để đảm bảo luồng hình ảnh luôn được đẩy về chính xác endpoint API của ứng dụng.

### 6.2 Xử lý dữ liệu luồng (Data Ingestion)
- **RAM (live):** Mỗi frame stream → `metricsHistory` (tối đa 50 điểm) + buffer ảnh live. Chart poll mỗi 2 giây từ RAM.
- **MongoDB (phiên camera):** Một document/phiên; chỉ ghi khi `totalWeeds` tăng — cập nhật `totalWeeds`, `updatedAt`, thêm 1 phần tử vào mảng `points[]` (tối đa 50). Không ghi từng frame → tránh đầy DB.
- **Blockchain (bất đồng bộ):** Khi `totalWeeds` tăng → `syncSessionToBlockchain()` (không chặn stream) → Gateway → chain ghi đè World State key `weed-total` (chỉ `totalWeeds` + `updatedAt`).
- **Telegram:** Khi `alertSent=true` và có ảnh → gửi cảnh báo qua `telegram.helper`.

## 7. Biểu đồ thống kê (Chart Rendering)
Biểu đồ theo dõi sự xuất hiện của cỏ dại trên giao diện được trực quan hóa bằng thư viện **Chart.js**, lấy nguồn dữ liệu từ hàm `getChartData()` tại backend.

- **Nguồn cung cấp dữ liệu (ưu tiên):**
  1. **RAM (`metricsHistory`):** Mỗi frame stream (~0,15s) — tối đa 50 điểm; chart poll mỗi 2 giây.
  2. **MongoDB (`points[]`):** Chỉ khi `totalWeeds` tăng — tối đa 50 mốc trong một phiên camera.
  3. **Fallback:** Truy vấn session hiện tại nếu RAM trống.
- **Cấu trúc dữ liệu cho Chart.js:** Dữ liệu trả về API được chuẩn hóa thành dạng mảng song song:
  - `labels`: Mảng chuỗi thời gian định dạng dạng `HH:MM:SS` dùng làm trục hoành (trục X).
  - `currentWeeds`: Mảng dữ liệu chứa số lượng cỏ dại xuất hiện tức thời trên từng khung hình độc lập (được vẽ bằng đồ thị Bar hoặc Line trên trục tung).
  - `totalWeeds`: Mảng số liệu luỹ kế tổng số cây cỏ dại đã phát hiện trong toàn bộ phiên chạy (tạo thành một đường Line Chart xu hướng tăng dần).
- Ở Frontend, các mảng này được truyền trực tiếp vào đối tượng cấu hình của Chart.js (`data.labels` và `data.datasets`) tạo nên một dashboard tương tác trực quan (Interactive Dashboard) liên tục cập nhật theo thời gian thực mỗi khi có dữ liệu mới từ backend.

## 8. Tích hợp Blockchain (Hyperledger Fabric) — trọng tâm hệ thống

Blockchain lưu **một bản ghi World State duy nhất** (key `weed-total`): `totalWeeds` lũy kế + `updatedAt`. Mỗi lần tổng tăng, chaincode **ghi đè** cùng key; Ledger vẫn giữ lịch sử giao dịch để kiểm tra.

| Thành phần | Vai trò |
|------------|---------|
| `VisionComputer/weed_detection.py` | YOLO stream → POST backend |
| `Backend/services/weed.service.ts` | RAM + Mongo; gọi chain **bất đồng bộ** khi `totalWeeds` tăng |
| `Backend/helpers/blockchain.helper.ts` | `POST /api/weed-detection` → Gateway |
| `blockchain-weed/application.gateway/app.ts` | Fabric SDK, verify, dashboard |
| `blockchain-weed/chaincode/index.ts` | `RecordWeedDetection`, `GetWeedRecord` |

Tắt chain: `BLOCKCHAIN_GATEWAY_URL=0`. Key tùy chỉnh: `WEED_WORLD_STATE_KEY` (mặc định `weed-total`).

### 8.1 Kiến trúc tổng thể

```mermaid
flowchart TB
    subgraph vision["Computer Vision"]
        PY[weed_detection.py<br/>YOLO + tracking]
    end

    subgraph backend["Backend Node.js"]
        API["POST /home/api/weed-detection/stream"]
        RAM[(metricsHistory max 50)]
        SVC[weed.service.ts]
        MONGO[(MongoDB 1 session/points)]
        HELPER[blockchain.helper.ts]
    end

    subgraph fabric["Hyperledger Fabric"]
        GW[Gateway :8080]
        CC[Chaincode WeedDetectionContract]
        WS[(World State key weed-total)]
        LEDGER[(Ledger + CouchDB state)]
    end

    UI[Frontend Chart.js + live frame]
    TG[Telegram alert]

    PY -->|~0.15s JSON + JPEG base64| API
    API --> SVC
    SVC --> RAM
    SVC --> UI
    SVC -->|totalWeeds tang| MONGO
    SVC -.->|void syncSessionToBlockchain| HELPER
    HELPER -->|POST totalWeeds updatedAt| GW
    GW -->|submitTransaction RecordWeedDetection| CC
    CC --> WS
    CC --> LEDGER
    SVC -->|alertSent| TG
```

### 8.2 Luồng ghi blockchain (khi phát hiện mới)

```mermaid
sequenceDiagram
    autonumber
    participant CV as Vision Python
    participant BE as Backend weed.service
    participant RAM as RAM metricsHistory
    participant DB as MongoDB session
    participant BH as blockchain.helper
    participant GW as Gateway app.ts
    participant CC as Chaincode
    participant WS as World State weed-total

    CV->>BE: POST /stream totalWeeds currentWeeds alertSent image
    BE->>RAM: push moi frame max 50
    BE->>BE: totalWeeds > lastSavedTotalWeeds?

    alt Khong tang — chi live chart
        BE-->>CV: 200 OK
    else totalWeeds tang
        BE->>DB: set totalWeeds updatedAt push points
        Note over BE,DB: Mongo dong bo — khong chan stream
        BE-->>CV: 200 OK
        BE->>BH: void syncSessionToBlockchain async
        BH->>GW: GET /api/weed-total optional
        BH->>GW: POST /api/weed-detection JSON
        GW->>CC: RecordWeedDetection weed-total payload
        CC->>WS: putState ghi de doc
        CC-->>GW: txId
        GW-->>BH: success + txId
    end
```

**Payload chain (tối giản):**

```json
{
  "docType": "weed_detection",
  "id": "weed-total",
  "totalWeeds": 16,
  "updatedAt": "2026-05-30T12:00:00.000Z"
}
```

### 8.3 World State và Ledger

```mermaid
flowchart LR
    subgraph invoke["Ghi — Invoke"]
        P[POST totalWeeds updatedAt]
        R[RecordWeedDetection]
        PUT[putState weed-total]
    end

    subgraph read["Doc — Query"]
        G[GetWeedRecord weed-total]
        Q[QueryWeedDetections docType]
    end

    P --> R --> PUT
    PUT --> WS[(World State 1 key)]
    G --> WS
    Q --> WS

    PUT -.->|moi lan tang| TX[Block Transaction]
    TX --> LEDGER[(Ledger bat bien)]
```

- **World State:** luôn **một** giá trị hiện tại tại key `weed-total`.
- **Ledger:** mỗi lần `totalWeeds` tăng tạo transaction mới (txId trả về Gateway).
- **Mongo vs chain:** Mongo lưu chi tiết phiên (`points[]`, ảnh live); chain chỉ chứng nhận **tổng lũy kế** phục vụ kiểm định / verify.

### 8.4 Luồng xác minh (Gateway Dashboard)

```mermaid
sequenceDiagram
    participant User as Nguoi kiem tra
    participant UI as Gateway Dashboard
    participant GW as app.ts /api/verify
    participant CC as GetWeedRecord
    participant WS as World State

    User->>UI: Dan JSON CouchDB Fauxton id key doc
    alt Dien tu chain
        UI->>GW: GET /api/weed-total
        GW->>CC: evaluateTransaction
        CC->>WS: getState
        CC-->>UI: doc chain
    end
    User->>UI: Nut Verify
    UI->>GW: POST /api/verify body JSON
    GW->>GW: parse doc hoac root
    GW->>CC: doc chain hien tai
    GW->>GW: so sanh id docType totalWeeds updatedAt
    GW-->>UI: matches mismatches tampered warning
```

So khớp: `id` = `weed-total`, `docType` = `weed_detection`, `totalWeeds`, `updatedAt`. Trường `rev` CouchDB **không** dùng để verify.

### 8.5 So sánh lưu trữ (hybrid)

```mermaid
flowchart TB
    subgraph realtime["Thoi gian thuc"]
        RAM2[RAM moi frame]
        LIVE[Live JPEG buffer]
    end

    subgraph appdb["Ung dung"]
        M2[Mongo 1 doc/session points max 50]
    end

    subgraph trust["Tin cay / kiem dinh"]
        C2[Chain weed-total totalWeeds updatedAt]
    end

    STREAM[YOLO stream] --> RAM2
    STREAM --> LIVE
    STREAM -->|chi khi total tang| M2
    STREAM -->|async chi khi total tang| C2
```

| Kênh | Khi ghi | Nội dung chính |
|------|---------|----------------|
| RAM | Mỗi frame | `currentWeeds`, `totalWeeds`, thời gian |
| MongoDB | `totalWeeds` tăng | Session + `points[]` |
| Blockchain | `totalWeeds` tăng | World State `weed-total` |
| Telegram | `alertSent` + ảnh | Cảnh báo |

### 8.6 Khởi động tham chiếu

```mermaid
flowchart LR
    A[Fabric network + deploy chaincode] --> B[Gateway npm start port 8080]
    B --> C[Backend BLOCKCHAIN_GATEWAY_URL]
    C --> D[startCamera spawn Python]
    D --> E[Stream POST backend]
```

```bash
# Gateway (thư mục blockchain-weed/application.gateway)
npm start

# Backend — trỏ tới gateway (mặc định http://localhost:8080)
# BLOCKCHAIN_GATEWAY_URL=0  # tắt đồng bộ chain
```

### Tại sao dùng Blockchain?

1. **Toàn vẹn số liệu lũy kế:** `totalWeeds` trên Ledger khó sửa ngầm so với MongoDB thuần.
2. **Verify độc lập:** Dashboard Gateway so JSON CouchDB/Fauxton với chain — phát hiện lệch / giả mạo.
3. **Hiệu năng:** Stream không chờ Fabric; chỉ invoke khi tổng **tăng**.
4. **Mở rộng:** Dữ liệu chuẩn trên chain có thể gắn hợp đồng thông minh, robot nhổ cỏ, báo cáo VietGAP/GlobalGAP.
