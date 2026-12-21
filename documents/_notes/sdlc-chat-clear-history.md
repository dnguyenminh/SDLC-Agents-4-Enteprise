# Cách xóa chat history của panel "SDLC Chat"

Panel "SDLC Chat" (extension `dnguyenminh.sdlc-agents-4-enterprise`) lưu toàn bộ
chat history (tabs + tin nhắn + messageHistory) vào 1 file JSON trên đĩa:

```
%APPDATA%\Kiro\User\globalStorage\dnguyenminh.sdlc-agents-4-enterprise\chat-state.json
```

- Đây là `globalStorageUri` (persistent, không phải workspaceState, không có giới hạn 3MB).
- File do `StateManager` quản lý (`extension/src/chat-panel/StateManager.ts`):
  `save()` ghi file, `load()` đọc file, `restoreChatState()` nạp lại khi webview ready.
- Xóa file = xóa vĩnh viễn toàn bộ history (KHÔNG có backup).

## Lưu ý quan trọng khi Kiro ĐANG chạy

- Extension giữ state trong RAM (webview `chatStore` + engine). Khi có tin nhắn mới /
  đổi tab, nó GHI LẠI toàn bộ history từ RAM ra file.
- Vì vậy xóa file lúc Kiro đang chạy chỉ là tạm thời — history sẽ quay lại.
- Muốn xóa vĩnh viễn: ĐÓNG hẳn Kiro trước, rồi xóa file, sau đó mở lại.

## 2 cách xóa

### Cách 1 — Xóa trên đĩa (dứt điểm, cần đóng Kiro)
1. Đóng Kiro.
2. Xóa file `chat-state.json` ở đường dẫn trên.
3. Mở lại Kiro → panel trống, sẵn sàng session mới.

### Cách 2 — Không đóng Kiro (dùng UI của panel)
- Gõ `/clear` trong ô chat của panel "SDLC Chat" (slash command "Clear chat history"),
  hoặc dùng nút New Chat / xóa tab.
- Lệnh `/clear` → message `chat:clearHistory` / `chat:startFresh` →
  `engine.clearChat(tabId)` (xóa cả history trong RAM của engine), webview tự lưu state trống.