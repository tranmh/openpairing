import type { HelpContent } from "./content";
import { API_TOKENS_URL, MCP_SNIPPETS } from "./mcp-snippets";

// Machine-translated help content (vi); structure mirrors content.ts.
export const contentVi: HelpContent = {
  "pageTitle": "Trợ giúp",
  "pageSubtitle": "Chào mừng đến với OpenPairing — hệ thống quản lý giải cờ vua. Tại đây bạn sẽ thấy tổng quan về tất cả các tính năng.",
  "tocTitle": "Nội dung",
  "playerSectionTitle": "Dành cho kỳ thủ, phụ huynh và huấn luyện viên",
  "arbiterSectionTitle": "Dành cho trọng tài và ban tổ chức giải",
  "adminSectionTitle": "Dành cho quản trị viên",
  "developerSectionTitle": "Dành cho nhà phát triển",
  "playerSection": [
    {
      "id": "public-tournament-view",
      "title": "Trang công khai của giải đấu",
      "icon": "🌐",
      "items": [
        {
          "title": "Bảng xếp hạng trực tiếp",
          "content": "Mỗi giải đấu được xuất bản đều có trang công cộng riêng. Bạn có thể nhìn thấy thứ hạng hiện tại với điểm và hệ số phụ bất cứ lúc nào mà không cần đăng nhập."
        },
        {
          "title": "Cặp đấu",
          "content": "Trang này cho thấy cặp đấu của vòng hiện tại và các vòng trước — ai đấu với ai, số bàn và kết quả."
        },
        {
          "title": "Bảng chéo",
          "content": "Kết quả giữa các kỳ thủ trong nháy mắt. Đặc biệt hữu ích cho các giải đấu vòng tròn."
        },
        {
          "title": "Danh sách kỳ thủ",
          "content": "Danh sách đầy đủ các kỳ thủ đã đăng ký với hệ số (Elo, DWZ) và câu lạc bộ."
        },
        {
          "title": "Sự kiện và giải đấu liên kết",
          "content": "Nhiều giải đấu có thể được nhóm lại dưới một sự kiện (v. d., open + U18 + Seniors trong cùng một cuối tuần, hoặc Standard + Bitz tại cùng một lễ hội). Thăm dò / công cộng/ buổi chiều/ [slug] cho trung tâm chung với một tổng quát và liên kết vào mỗi tiểu cơ sở. Trên mỗi trang của giải đấu, một thanh nằm phía trên thanh điều hướng liệt kê các giải đấu chị — một nút bấm giữa họ mà không cần mở lại trung tâm.",
          "badges": [
            "Events",
            "Hub",
            "Sibling switcher"
          ]
        },
        {
          "title": "Thông báo khi có vòng mới",
          "content": "Trên trang giải đấu công khai, chạm vào “Thông báo cho tôi”, cho phép thông báo, tìm tên của bạn (hoặc số xuất phát) rồi lưu — không cần tài khoản, không cần email. Bạn có thể chọn tối đa 20 kỳ thủ cho mỗi giải đấu (ví dụ với tư cách phụ huynh hoặc huấn luyện viên), các đội trong giải đồng đội, hoặc “Cả giải đấu”. Một thông báo xác nhận đến ngay sau khi lưu; nếu không thấy, thiết bị của bạn đang chặn thông báo. Ngay khi trọng tài xếp cặp một vòng, bạn nhận một thông báo cho mỗi kỳ thủ với bàn, màu quân và đối thủ (hoặc “miễn đấu”); với đội là trận đấu và — khi đội hình đã được nhập — bàn và màu quân. Nếu trọng tài thay đổi cặp đấu, một thông báo “thay đổi” sẽ thay thế thông báo trước, nhưng chỉ cho những kỳ thủ bị ảnh hưởng; nếu vòng bị xóa, bạn sẽ nhận tin cặp đấu đã bị rút lại. Trong giải vòng tròn, vòng đầu tiên đến ngay, mỗi vòng sau đến khi vòng trước đã đấu xong. Kết quả và bảng xếp hạng không được gửi; thông báo cũ hơn 2 giờ sẽ bị bỏ.",
          "badges": [
            "Push",
            "No account"
          ]
        },
        {
          "title": "Thông báo: iPhone, dừng, theo từng thiết bị",
          "content": "Trên iPhone và iPad (iOS 16.4 trở lên), thông báo chỉ hoạt động với các trang trên Màn hình chính: chạm Chia sẻ trong Safari, chọn “Thêm vào MH chính”, mở biểu tượng mới và chạm “Thông báo cho tôi” ở đó. Để dừng, hãy mở lại “Thông báo cho tôi” và bỏ tên hoặc chọn “Dừng mọi thông báo”; bạn cũng có thể chặn thông báo trong trình duyệt. Mọi thứ tự kết thúc 14 ngày sau giải đấu. Lựa chọn của bạn chỉ áp dụng cho thiết bị bạn đã lưu — trên điện thoại thứ hai, hãy thiết lập ở đó. Nếu trọng tài khôi phục bản sao lưu của giải đấu, các lựa chọn sẽ mất và bạn cần lưu lại.",
          "badges": [
            "iPhone",
            "Per device"
          ]
        }
      ]
    },
    {
      "id": "kiosk-display",
      "title": "Màn hình kiosk tại phòng thi đấu",
      "icon": "📺",
      "items": [
        {
          "title": "Kiosk là gì?",
          "content": "kiosk là một xem toàn màn hình không có cho TV hoặc máy chiếu trong phòng chơi. Nó quay tự động qua cặp đấu, bảng xếp hạng, kết quả mới nhất, bảng chéo, nhánh đấu KO và bảng xếp hạng đội — không có thanh điều hướng, không có băng cờ in. Mở/công chúng/kiosk/<slug> trực tiếp, hoặc cho bộ phân tích sử dụng trang thiết lập.",
          "badges": [
            "Full-screen",
            "Auto-rotate"
          ]
        },
        {
          "title": "Gửi kết quả từ kiosk",
          "content": "Khi bộ phân tích kết quả cho phép truy cập 1 trong địa chỉ Mạng kiosk, bạn có thể gõ tên, xem cặp, và báo cáo kết quả (vàng / Vẽ / đen). Kết quả được báo xuất hiện trong bảng điều khiển và được chấp thuận ở đó.",
          "badges": [
            "Tap-to-search",
            "Teams: no"
          ]
        },
        {
          "title": "Trang bên ngoài",
          "content": "Kiosk cũng có thể xoay trang web bên ngoài (các trang web, lịch trình, giấy tờ), giữa các ô xem giải đấu thông qua iframe. Một số trang web ngăn cản tôi sắp xếp lại — có thể thấy vào lúc chạy."
        }
      ]
    },
    {
      "id": "online-registration",
      "title": "Đăng ký trực tuyến",
      "icon": "📝",
      "items": [
        {
          "title": "Tự đăng ký",
          "content": "Nếu giám đốc giải đấu cho phép đăng ký trực tuyến, bạn có thể đăng ký trực tiếp qua trang đấu trường. Nhập tên, câu lạc bộ, và tùy chọn ID của bạn hoặc mã số hệ số quốc gia."
        },
        {
          "title": "Tìm kỳ thủ DSB",
          "content": "Trong khi đăng ký, anh có thể tìm tên mình trong cơ sở dữ liệu của Liên bang Cờ vua Đức. Các dữ liệu về DWZ và câu lạc bộ được điền tự động.",
          "badges": [
            "DSB"
          ]
        },
        {
          "title": "Trạng thái đăng ký",
          "content": "Tùy theo thiết lập, việc đăng ký của bạn sẽ được giám đốc giải đấu xem xét và phê chuẩn ngay lập tức."
        }
      ]
    },
    {
      "id": "player-portal",
      "title": "Cổng kỳ thủ và tài khoản",
      "icon": "🔑",
      "items": [
        {
          "title": "Truy cập bằng liên kết đăng nhập (magic link)",
          "content": "Thông qua cổng đấu thủ, bạn có thể xem dữ liệu giải đấu cá nhân. Truy cập qua một liên kết ma thuật được gửi cho email của bạn — không cần mật khẩu."
        },
        {
          "title": "Tổng quan cá nhân",
          "content": "Trong cánh cổng, bạn có thể thấy sự kết hợp, kết quả, và hiện tại. Theo dõi suốt giải đấu."
        },
        {
          "title": "Tài khoản kỳ thủ (PLAYER)",
          "content": "Đăng ký cho một giải đấu tự động tạo ra một tài khoản không có mật khẩu cho bạn. Ký tên vào /login với liên kết ma thuật đến email của bạn — không mật khẩu và không có bước đăng nhập riêng.",
          "badges": [
            "Passwordless"
          ]
        },
        {
          "title": "/me — Trang tổng quan của bạn",
          "content": "Tôi liệt kê tất cả các giải đấu mà các bạn đăng ký, với các vị trí trực tiếp và cặp tiếp theo. Cha mẹ và huấn luyện viên với nhiều kỳ thủ đã đăng ký có một bố trí đa kỳ thủ cho thấy mỗi kỳ thủ một lá bài.",
          "badges": [
            "Single",
            "Multi"
          ]
        },
        {
          "title": "Đăng ký nhiều kỳ thủ",
          "content": "Cha mẹ và huấn luyện viên có thể đăng ký nhiều kỳ thủ chỉ trong một dòng. Mối quan hệ (chính mình, trẻ em, nhà tù) bị chiếm giữ — đối với chính mình, hồ sơ công cộng được tự động công bố; đối với trẻ em, việc lấy hồ sơ được bảo tồn sau này.",
          "badges": [
            "Parents",
            "Trainers"
          ]
        },
        {
          "title": "Chuyển trẻ sang tài khoản riêng",
          "content": "Một khi một đứa trẻ đủ lớn, dòng chảy tách chúng ra khỏi tài khoản phụ huynh và huấn luyện viên của chúng. Tất cả hồ sơ kỳ thủ và việc chuyển giao hồ sơ công cộng, một bản ghi âm kiểm tra di chuyển.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "player-profile",
      "title": "Hồ sơ kỳ thủ công khai",
      "icon": "🪪",
      "items": [
        {
          "title": "Trang hồ sơ /public/players/…",
          "content": "Mỗi kỳ thủ có một trang hồ sơ công cộng với một biểu đồ nghề nghiệp DWZ, mã số đời người (số đông mỗi ban nhạc, cân bằng màu, đối thủ hàng đầu), và danh sách đầy đủ các giải đấu họ đã chơi."
        },
        {
          "title": "Nhận hồ sơ",
          "content": "Một hồ sơ không được nhận dạng là một trang chỉ đọc nhẹ với một nút « Claim ». Bạn có thể yêu cầu bằng đường dẫn thư điện tử hoặc ngay tại địa điểm bằng cách sử dụng một mã do trọng tài cấp tại chỗ.",
          "badges": [
            "Email-Claim",
            "Walk-In"
          ]
        },
        {
          "title": "Huy hiệu và thành tích",
          "content": "Hồ sơ thu thập các huy hiệu như người hùng bàn đấu, hạ gục người khổng lồ, bar derby và huy hiệu tích lũy trên tất cả các sự kiện."
        },
        {
          "title": "Nhận diện kỳ thủ quay lại",
          "content": "Nếu bạn đăng ký với một email mà hệ thống đã biết, nó nhận ra bạn là một kỳ thủ trở về và bề mặt dữ liệu hiện có của bạn cộng với một dấu nhắc 'nhận'."
        }
      ]
    },
    {
      "id": "player-highlights",
      "title": "Điểm nổi bật, lời nhắc và báo cáo",
      "icon": "✨",
      "items": [
        {
          "title": "Điểm nổi bật và thẻ chia sẻ",
          "content": "Một khi đã xác nhận được kết quả, hệ thống sẽ tạo ra những điểm nổi bật (tiếng gọi là dao kéo, thắng, câu lạc bộ derby, người hùng bàn đấu) và những thẻ OG có thể chia sẻ trong 120×630 và 108×1920 (Lịch sử).",
          "badges": [
            "Giant-Slayer",
            "Streak",
            "Club-Derby",
            "Board-Hero"
          ]
        },
        {
          "title": "Email khi công bố vòng",
          "content": "Khi một vòng được xuất bản, bạn nhận được một email với cặp đấu — số bàn, màu quân và thông tin đối thủg gửi đến hộp thư."
        },
        {
          "title": "Nhắc nhở T-7 / T-1",
          "content": "Cron gửi lời nhắc nhở một tuần và một ngày trước giải đấu để không ai quên xuất hiện.",
          "badges": [
            "Cron"
          ]
        },
        {
          "title": "Báo cáo kết thúc giải đấu",
          "content": "Sau khi sự kiện kết thúc, bạn nhận được báo cáo cá nhân với kết quả của mình, xem trước DWZ, vị trí cuối cùng, và mọi điểm nổi bật bạn kiếm được."
        },
        {
          "title": "Rút lui hoặc xin miễn đấu",
          "content": "Từ cánh cổng, bạn có thể rút lui hoặc xin miễn đấu. Yêu cầu được chuyển thẳng đến trọng tài giải đấu.",
          "badges": [
            "Withdrawal",
            "Bye Request"
          ]
        },
        {
          "title": "Khiếu nại kết quả",
          "content": "Nếu kết quả được xác nhận là sai, anh có thể tranh cãi từ cánh cổng. Ông trọng tài thấy khiếu nại trên bảng điều khiển và quyết định.",
          "badges": [
            "Dispute"
          ]
        }
      ]
    },
    {
      "id": "player-data-rights",
      "title": "Dữ liệu và quyền của bạn (GDPR)",
      "icon": "🔒",
      "items": [
        {
          "title": "Xuất dữ liệu",
          "content": "Từ cánh cổng, bạn có thể tải về một tập tin JSON đã được ký tên chứa tất cả dữ liệu đã lưu trữ của bạn — tính khả thi của dữ liệu dưới nghệ thuật GDPR 20.",
          "badges": [
            "Art. 20"
          ]
        },
        {
          "title": "Xóa dữ liệu với thời hạn ân hạn 7 ngày",
          "content": "Anh có thể yêu cầu xóa. Sau một khoảng thời gian 7 ngày, dữ liệu này là những hồ sơ ẩn danh và phụ thuộc (được xác định, kết quả) được đưa ra chính xác - kết quả lịch sử vẫn còn nguyên vẹn.",
          "badges": [
            "Anonymisation"
          ]
        }
      ]
    },
    {
      "id": "check-in-en",
      "title": "Điểm danh",
      "icon": "✅",
      "items": [
        {
          "title": "Điểm danh bằng mã QR",
          "content": "Nếu giám đốc giải đấu đã cho phép đăng ký, bạn có thể kiểm tra tại địa điểm thông qua mã QR. Điều này cho những người tổ chức biết ai đang hiện diện."
        }
      ]
    },
    {
      "id": "result-submission",
      "title": "Báo kết quả",
      "icon": "📊",
      "items": [
        {
          "title": "Báo kết quả",
          "content": "Tùy thuộc vào thiết lập giải đấu, bạn có thể tự báo kết quả ván đấu sau khi đấu xong. Có ba chế độ:"
        },
        {
          "title": "Chế độ: Trọng tài phê duyệt",
          "content": "Bạn báo kết quả, trọng tài xem xét và xác nhận. Cho đến khi xác nhận, nó vẫn được lưu giữ như một đề nghị.",
          "badges": [
            "Arbiter Approve"
          ]
        },
        {
          "title": "Chế độ: Cả hai xác nhận",
          "content": "Cả hai kỳ thủ phải xác nhận kết quả. Nếu các đơn đệ không khớp, một khiếu nại được tạo để trọng tài giải quyết.",
          "badges": [
            "Both Confirm"
          ]
        },
        {
          "title": "Chế độ: Ghi nhận trực tiếp",
          "content": "Kết quả được chấp nhận ngay lập tức — không cần xác nhận thêm.",
          "badges": [
            "Direct Submit"
          ]
        }
      ]
    },
    {
      "id": "standings-tiebreaks",
      "title": "Bảng xếp hạng và hệ số phụ",
      "icon": "🏆",
      "items": [
        {
          "title": "Thứ hạng được tính thế nào?",
          "content": "Kỳ thủ được sắp xếp theo điểm số. Khi kỳ thủ bị ràng buộc vào điểm số, điểm phá thai quyết định vị trí xếp hạng cuối cùng."
        },
        {
          "title": "Buchholz",
          "content": "Điểm Buchholz là tổng điểm của tất cả đối thủ của anh. Đối thủ của anh càng mạnh, Buchholz của anh càng cao. Buchholz Cắt 1 giảm điểm số của đối thủ yếu nhất.",
          "badges": [
            "Swiss"
          ]
        },
        {
          "title": "Sonneborn-Berger (SB)",
          "content": "Điểm Sonneborn-Berger đếm các điểm của đối thủ mà bạn đã đánh bại, và một nửa điểm của đối thủ mà bạn vẽ cùng. Đặc biệt phổ biến trong các giải đấu tròn.",
          "badges": [
            "Round Robin"
          ]
        },
        {
          "title": "Các hệ số phụ khác",
          "content": "Chương trình OpenPairing hỗ trợ trên 25 hệ thống tách rời khác nhau, bao gồm điểm số ngày càng tăng, trình diễn Rating, FUD Fine, Koya System, Direct Enbicker, và nhiều hệ thống khác nữa."
        },
        {
          "title": "Xem thử DWZ (không chính thức)",
          "content": "Cột 'DWZ' cho thấy hệ số DWZ mới ước tính của mỗi kỳ thủ Đức sau mỗi vòng, dựa trên các ván đã hoàn thành. Nó thực hiện DSB Wertungsordnung (Anng 1.2: hệ số phát triển với gia tốc dưới 20 kỳ thủ và phanh cho kỳ thủ dưới DWZ 1300 với kết quả tiêu cực). Cho vay nặng lãi và chứng khoán bị loại trừ. DWZ chính thức chỉ do DSB tính chính thức — ô xem thử này không ràng buộc. Nhấn vào tên một kỳ thủ để xem biểu đồ theo từng vòng.",
          "badges": [
            "DSB",
            "Preview"
          ]
        },
        {
          "title": "Hệ số hiện tại và hệ số khi bắt đầu",
          "content": "Trong các giải đấu dài (e.g., nửa năm vô địch câu lạc bộ) DWZ hoặc Elo có thể thay đổi giữa các vòng. Sau đó, bảng xếp hạng cho thấy hệ số được cố định tại giải đấu bắt đầu (dùng cho việc gieo hạt giống và thắt cà vạt) và tỷ lệ trực tiếp hiện nay, cạnh nhau, khi họ phân chia. Sự chia rẽ và rạn nứt liên tục sử dụng tỷ lệ bắt đầu, chỉ hiển thị theo giá trị trực tiếp.",
          "badges": [
            "Start",
            "Live"
          ]
        }
      ]
    },
    {
      "id": "reading-crosstable",
      "title": "Đọc bảng chéo",
      "icon": "📋",
      "items": [
        {
          "title": "Bảng chéo cho thấy gì?",
          "content": "Dấu chéo cho thấy tất cả kết quả giữa kỳ thủ trong một ma trận. Mỗi tế bào chứa kết quả chống lại đối thủ của mỗi đối thủ (1 = chiến thắng, = rút ra, 0 = mất mát). Nó là trung tâm tổng quát đặc biệt trong các giải đấu tròn-robin."
        }
      ]
    },
    {
      "id": "multi-stage-tournaments",
      "title": "Giải đấu nhiều giai đoạn",
      "icon": "🔗",
      "items": [
        {
          "title": "Vòng loại và vòng chung kết trong một giải đấu",
          "content": "Một số giải đấu diễn ra theo nhiều giai đoạn: đầu tiên là vòng loại (nhóm Thụy Sĩ hoặc vòng tròn tính điểm), sau đó là giai đoạn cuối cùng dưới dạng loại trực tiếp hoặc bảng xếp hạng. Nó vẫn là một giải đấu duy nhất có một địa chỉ công khai duy nhất — bạn không bao giờ phải chuyển đổi giữa hai trang giải đấu.",
          "badges": [
            "1 tournament",
            "several stages"
          ]
        },
        {
          "title": "Các tab giai đoạn",
          "content": "Một dải tab liệt kê mọi giai đoạn nằm phía trên bảng xếp hạng, các cặp đấu và bảng chéo. Mỗi giai đoạn có bảng riêng; số vòng chạy liên tục trong toàn bộ giải đấu. Việc chuyển đổi các giai đoạn sẽ giữ nguyên bộ lọc danh mục và chế độ xem hiện tại của bạn, đồng thời chỉ đặt lại lựa chọn vòng đấu. Vòng đấu loại trực tiếp không có bảng chéo - thay vào đó nó hiển thị bảng đấu."
        },
        {
          "title": "Xếp hạng cuối cùng qua tất cả các giai đoạn",
          "content": "Khi giai đoạn cuối cùng hoàn thành, tab 'Xếp hạng cuối cùng' sẽ xuất hiện. Nó hợp nhất mọi giai đoạn thành một bảng kết thúc: ai về đích xa hơn trước những người bị loại trước đó và bên trong một giai đoạn, bảng xếp hạng của giai đoạn đó sẽ quyết định. Trước đó, có ghi chú giải thích rằng thứ hạng cuối cùng chỉ được giải quyết sau chặng cuối.",
          "badges": [
            "Final ranking"
          ]
        },
        {
          "title": "Đấu phụ và vòng xếp hạng",
          "content": "Nếu những người tham gia bằng điểm và trong mỗi trận hòa ở vòng loại, trọng tài có thể tổ chức một trận đấu loại trực tiếp - một giai đoạn ngắn của riêng mình chỉ quyết định các ghế tranh chấp; nó được đánh dấu là trận đấu loại trực tiếp trong dải tab. Trong vòng xếp hạng, không ai bị loại: trận đấu tiếp tục sau khi thua cho đến khi mọi vị trí đều được diễn ra.",
          "badges": [
            "Playoff",
            "Placement round"
          ]
        }
      ]
    },
    {
      "id": "player-rankings",
      "title": "Bảng xếp hạng và thống kê kỳ thủ",
      "icon": "🧮",
      "items": [
        {
          "title": "Xếp hạng từ DWZ và Elo",
          "content": "/public/players/rankings cung cấp danh sách xếp hạng được xây dựng từ danh sách DWZ và FIDE nhập khẩu của Đức, có thể lọc theo loại xếp hạng, liên đoàn, tiểu bang, thành phố, câu lạc bộ, độ tuổi và giới tính. Các trang đích được tạo sẵn tồn tại cho Đức, từng tiểu bang liên bang, phụ nữ, U8 đến U25, người cao tuổi 50+/65+ và Elo tiêu chuẩn/nhanh/chớp nhoáng. Theo mặc định, những kỳ thủ không hoạt động sẽ bị ẩn; 10.000 địa điểm đầu tiên có thể truy cập được (50 địa điểm mỗi trang).",
          "badges": [
            "DWZ",
            "Elo",
            "Filters"
          ]
        },
        {
          "title": "Tìm tài năng",
          "content": "Công cụ tìm kiếm tài năng liệt kê những kỳ thủ trẻ có mức tăng lớn nhất trong phân vị năm sinh của họ trong 1, 3, 6 hoặc 12 tháng - các đường cong tăng dần nổi bật trước khi xếp hạng tuyệt đối. Kỳ thủ không có đủ lịch sử xếp hạng sẽ không xuất hiện."
        },
        {
          "title": "Hệ số điều chỉnh theo tuổi (chỉ số tài năng)",
          "content": "Xếp hạng được điều chỉnh theo độ tuổi là hệ số của một kỳ thủ trừ đi hệ số trung vị của tất cả những người sinh cùng năm: tích cực có nghĩa là mạnh hơn một kỳ thủ điển hình ở độ tuổi đó. Danh sách này sắp xếp theo tỷ lệ phần trăm độ tuổi để những học sinh cấp dưới khỏe mạnh không bị chôn vùi dưới những người lớn khỏe mạnh hơn. Năm sinh có ít hơn 30 kỳ thủ được xếp hạng sẽ bị loại bỏ.",
          "badges": [
            "Cohort median"
          ]
        },
        {
          "title": "Bản đồ phần trăm",
          "content": "Bản đồ phân vị cho thấy, đối với mỗi năm sinh, xếp hạng ở phân vị thứ 5, 10, 25, 50, 75, 90 và 95 - 'ở độ tuổi của tôi thì tốt như thế nào?'. Nó mô tả những kỳ thủ hiện có và rõ ràng không phải là một dự báo về cách xếp hạng phát triển theo độ tuổi."
        },
        {
          "title": "Kỳ thủ có hệ số thấp hơn thực lực",
          "content": "Danh sách này so sánh hiệu suất giải đấu trên nền tảng này với DWZ đã công bố: xếp hạng hiệu suất (xếp hạng đối thủ trung bình + 400 × (thắng - thua) / trận) trừ DWZ, trong khoảng thời gian 12 tháng luân phiên, chỉ kiểm soát thời gian tiêu chuẩn, ít nhất 10 ván tính hệ số. Các ván xử thua, miễn đấu và đối thủ không được xếp hạng sẽ không được tính.",
          "badges": [
            "Perf gap",
            "min. 10 games"
          ]
        },
        {
          "title": "Các mốc kỷ lục",
          "content": "Bảng 'trẻ nhất đạt 1200/1400/1600/1800/2000/2200' hiển thị ai vượt qua ngưỡng xếp hạng sớm nhất. Việc bắt giữ chỉ bắt đầu vào tháng 7 năm 2026, vì vậy các bảng sẽ đầy dần theo thời gian; độ tuổi được tính từ năm sinh (các nguồn không có ngày sinh) và bất kỳ ai đã vượt quá ngưỡng khi bắt đầu chụp đều bị ẩn theo mặc định.",
          "badges": [
            "since July 2026"
          ]
        },
        {
          "title": "Những con số đến từ đâu",
          "content": "Mọi danh sách đều được lấy từ danh sách xếp hạng DWZ và FIDE đã nhập và được tính toán lại sau mỗi lần nhập danh sách - DWZ hàng ngày bất cứ khi nào cổng xếp hạng cung cấp dữ liệu đã thay đổi, FIDE hàng tháng. Đây là một bài thuyết trình không chính thức; các ấn phẩm của Liên đoàn Cờ vua Đức và FIDE vẫn có thẩm quyền. Phần trăm, giá trị được điều chỉnh theo độ tuổi và so sánh các mốc quan trọng cần ít nhất 30 kỳ thủ trong một năm sinh, nếu không thì trường sẽ trống. Khu vực và câu lạc bộ đến từ chìa khóa câu lạc bộ DWZ, vì vậy những kỳ thủ chỉ thuộc FIDE không có khu vực."
        }
      ]
    },
    {
      "id": "clubs-and-overall-stats",
      "title": "Câu lạc bộ và thống kê tổng thể",
      "icon": "🏛️",
      "items": [
        {
          "title": "Danh mục câu lạc bộ",
          "content": "/public/clubs cho phép bạn tìm kiếm các câu lạc bộ theo tên, mã bưu điện hoặc thành phố và sắp xếp theo số lượng thành viên, DWZ trung bình, Elo trung bình hoặc tên. Mỗi trang câu lạc bộ hiển thị số lượng thành viên, mức trung bình DWZ/Elo và xếp hạng hàng đầu, bản đồ vị trí và danh sách thành viên."
        },
        {
          "title": "Chỉ số phát triển trẻ",
          "content": "Chỉ số phát triển thanh thiếu niên xếp hạng các câu lạc bộ theo sự tiến bộ của cấp dưới thay vì sức mạnh hàng đầu: mức tăng phần trăm trung bình của các thành viên U25 trong 12 tháng, số lượng nhân viên U25, số lượng kỳ thủ trẻ trong top 10% và điểm trung bình được điều chỉnh theo độ tuổi. Chỉ những câu lạc bộ có đủ thành viên U25 tích cực mới được đưa vào danh sách; các số liệu đến từ danh sách DWZ.",
          "badges": [
            "U25",
            "DWZ"
          ]
        },
        {
          "title": "Trang thống kê",
          "content": "/public/stats tóm tắt mọi danh sách xếp hạng được nhập: số câu lạc bộ, kỳ thủ được xếp hạng DWZ và xếp hạng Elo, hai biểu đồ phân bổ xếp hạng và các câu lạc bộ hàng đầu theo DWZ trung bình và Elo trung bình."
        },
        {
          "title": "Xuất và in",
          "content": "Mỗi danh sách này có thể được xuất dưới dạng JSON và có chế độ xem in riêng — tiện dụng cho các báo cáo câu lạc bộ và ứng dụng tài trợ cho giới trẻ.",
          "badges": [
            "JSON",
            "Print"
          ]
        }
      ]
    },
    {
      "id": "more-features",
      "title": "Thêm tính năng cho kỳ thủ",
      "icon": "✨",
      "items": [
        {
          "title": "Giải đấu loại trực tiếp",
          "content": "Các giải đấu hạ màn được hiển thị dưới dạng nhánh đấu. Thua một trận là bạn bị loại (hoặc rơi vào bên thất bại trong song đạo). Hạt giống thường được xếp theo hệ số. Một số sự kiện cũng bao gồm trận đấu lần thứ 3.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "Giải đấu WAM",
          "content": "WAM ( Chế độ bằng tiếng Việt) chia kỳ thủ thành nhóm chơi tròn-robin giữa họ. Mỗi nhóm có bàn riêng. Một số sự kiện WM tiếp theo là giai đoạn loại trực tiếp giữa những người thắng cuộc.",
          "badges": [
            "WAM"
          ]
        },
        {
          "title": "Đăng ký chỉ theo lời mời",
          "content": "Một số giải đấu được đánh dấu là chỉ khách mời. Đăng ký sau đó chỉ làm việc thông qua một liên kết các tổ chức gửi cho cá nhân bạn. Giải đấu vẫn được công khai nhìn thấy, nhưng anh không thể đăng ký nếu không có vật tượng trưng.",
          "badges": [
            "Invite-Only"
          ]
        },
        {
          "title": "Cài đặt ứng dụng và truy cập ngoại tuyến",
          "content": "OpenPairing là một PWA: bạn có thể cài đặt nó như là một ứng dụng từ trình duyệt của bạn (icon trong thanh địa chỉ trên màn hình nền, 'Ad to Home Screen' trên di động). Các trang giải đấu công cộng — bảng xếp hạng, cặp đấu, bảng chéo, danh sách kỳ thủ — vẫn xem được sau khi đã tải.",
          "badges": [
            "PWA",
            "Offline"
          ]
        },
        {
          "title": "Liên kết đăng nhập đã hết hạn",
          "content": "Liên kết ma thuật của kỳ thủ có giới hạn. Nếu liên kết của bạn không hoạt động nữa, hãy yêu cầu một đường dẫn mới từ cổng — nó được gửi ngay lập tức qua email."
        },
        {
          "title": "Thân thiện với di động và bản in",
          "content": "Các trang giải đấu công cộng được tối ưu hóa cho điện thoại thông minh và vận chuyển một tờ quảng cáo in tận tụy, vì vậy bảng xếp hạng và cặp đấu hiển thị rõ ràng trên giấy tại địa điểm."
        },
        {
          "title": "Chia sẻ thay vì in",
          "content": "Một hộp thoại xác nhận 'Save-Pper' xuất hiện trước mỗi bản in, lướt qua địa chỉ URL trực tiếp, một nút sao chép, và một mã QR: khán giả quét nó trên điện thoại của họ và thấy vị trí, sự kết hợp và trực tiếp không cần giấy. In vẫn là một nhấp chuột đi nếu bạn thực sự cần nó. Mỗi trang được in cũng mang theo một dấu 'sống' kín đáo:... băng cờ với URL.",
          "badges": [
            "Save paper",
            "Confirm dialog"
          ]
        },
        {
          "title": "Trang chủ có tìm kiếm và bộ lọc",
          "content": "Trang hạ cánh công cộng có tính năng nổi bật, bốn mảnh chuẩn, tìm kiếm bị tắt, và bộ lọc (format, trạng thái, sắp xếp) với trạng thái địa chỉ URL. Thanh phụ mang theo dữ liệu, bảng dẫn đường xuyên tuyến, và một thiết bị điều khiểniCal/RSS đăng ký.",
          "badges": [
            "Search",
            "Filter",
            "iCal",
            "RSS"
          ]
        },
        {
          "title": "Lưu giải đấu",
          "content": "Gõ vào thẻ tín dụng để lưu giải vô danh vào cookie (op2 lưu, tối đa 50 IDs). Một hàng 'Saved' trên trang hạ cánh mang họ trở lại."
        },
        {
          "title": "Chuyển chế độ (Công khai ↔ Chỉnh sửa)",
          "content": "Khi bạn đã đăng nhập, nút chuyển Mắt/Cờ lê luôn hiển thị — nút này chuyển giữa chế độ xem công khai và trang chỉnh sửa của giải đấu hiện tại. Các trang giải đấu công khai cũng hiển thị nhãn 'Sửa' cho chủ sở hữu và quản trị viên.",
          "badges": [
            "Eye",
            "Wrench"
          ]
        },
        {
          "title": "Thông tin pháp lý và quyền riêng tư",
          "content": "Thông báo pháp lý trực tiếp tại /impressum và /datenschutz (các trang điều lệ Đức). Cả hai đều có thể tiếp cận mà không cần đăng nhập."
        }
      ]
    }
  ],
  "arbiterSection": [
    {
      "id": "tournament-creation",
      "title": "Tạo giải đấu",
      "icon": "🏗️",
      "items": [
        {
          "title": "Thể thức giải đấu",
          "content": "OpenPairing hỗ trợ bảy định dạng: Hệ thống Thụy Sĩ, Round Robin, hệ thống Thụy Sĩ cho các đội (Swiss Team), Round Robin for Teams (R Team), WAM (hệ thống làm bằng), knockout và Knockout Team. Mỗi dạng có những quy tắc riêng và ghép lại.",
          "badges": [
            "Swiss",
            "Round Robin",
            "Swiss Team",
            "RR Team",
            "WAM",
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "Thời gian thi đấu",
          "content": "Chọn giữa Standard, Rapid, và Bitz. Việc kiểm soát thời gian ảnh hưởng đến danh sách hệ số và việc tính Elo.",
          "badges": [
            "Standard",
            "Rapid",
            "Blitz"
          ]
        },
        {
          "title": "Cài đặt cơ bản",
          "content": "Hãy xác định số vòng, địa điểm, ngày tháng, tổ chức, giám đốc điều hành giải đấu. Bạn cũng có thể xác định xem giải đấu có được tính Elo và hệ số quốc gia hay không."
        },
        {
          "title": "Slug công khai",
          "content": "Chỉ định một con sên thân thiện với người dùng (v. d., 'club-championship-26') cho URL công cộng."
        }
      ]
    },
    {
      "id": "events",
      "title": "Sự kiện",
      "icon": "📅",
      "items": [
        {
          "title": "Một sự kiện là gì?",
          "content": "Một nhóm sự kiện gồm nhiều cuộc thi đấu dưới một cây dù (v. d., Open + U18 + Seniors trong cùng một cuối tuần, hoặc Standard + Bitz tại cùng một lễ hội). Mối quan hệ là tối ưu - giải đấu độc lập mà không có sự kiện nào diễn ra y hệt như trước.",
          "badges": [
            "0..1:N",
            "Opt-in"
          ]
        },
        {
          "title": "Trang sự kiện công khai",
          "content": "Mỗi sự kiện có trang công cộng riêng tại / công cộng/ buổi chiều / [slug] với một tổng quan, ngày quan trọng, và một danh sách các tầng phụ. Những kỳ thủ và khán giả đã hạ cánh ở một nơi và nhảy từ đó xuống tầng phụ."
        },
        {
          "title": "Thanh điều hướng và thanh giải đấu liên kết",
          "content": "Khi một giải đấu thuộc về một sự kiện, một mảnh vụn bánh mì với tên sự kiện và một thanh thuốc với các giải đấu nữ xuất hiện trên bảng điều khiển thẻ — nhanh chóng chuyển đổi giữa các tầng phụ mà không mở cửa lại trung tâm.",
          "badges": [
            "Breadcrumb",
            "Pill switcher"
          ]
        },
        {
          "title": "Bảo vệ khác chủ sở hữu",
          "content": "Tạo ra hoặc tổ chức một giải đấu cho một sự kiện mà bạn cũng sở hữu sự kiện này. Một trợ lý được thử nghiệm (Asert Attachable) bao gồm tất cả các đường dẫn — PST/PUT trên / api/tourments và tập trung PUT / api / uourments/ [id]/ Alightt — do đó, người phân chia không thể lấy một sự kiện khác bằng cách gắn vào nó.",
          "badges": [
            "Owner check"
          ]
        }
      ]
    },
    {
      "id": "player-management",
      "title": "Quản lý kỳ thủ",
      "icon": "👥",
      "items": [
        {
          "title": "Thêm kỳ thủ",
          "content": "Thêm từng kỳ thủ với tên, hệ số, câu lạc bộ, chứng minh thư và các lĩnh vực khác. Hoặc sử dụng phần lớn quan trọng để thêm nhiều kỳ thủ cùng một lúc."
        },
        {
          "title": "Tìm kỳ thủ",
          "content": "Tìm kiếm cơ sở dữ liệu DSB và các danh sách hệ số đã nhập (FIDE hoặc quốc gia) để thêm kỳ thủ với hệ số DWZ/Elo đúng. Theo mặc định, tìm kiếm khớp từ đầu danh sách. Tiền tố có * để tìm kiếm bất cứ nơi nào trong tên.",
          "badges": [
            "DSB",
            "FIDE"
          ]
        },
        {
          "title": "Sắp xếp và đánh số",
          "content": "Kỳ thủ có thể được đánh số lại và đánh số lại theo nhiều tiêu chuẩn (ví dụ: hệ số, tên hoặc hạt giống). Chế độ sắp xếp hiển thị là có thể cấu hình: hệ số quốc gia, hệ số quốc tế, cả hai hoặc giá trị cao nhất.",
          "badges": [
            "Resort",
            "Renumber"
          ]
        },
        {
          "title": "Nhập hàng loạt",
          "content": "Nhập danh sách kỳ thủ từ tập tin văn bản hay CNV. Bản đồ cột rất linh hoạt.",
          "badges": [
            "Bulk Import"
          ]
        }
      ]
    },
    {
      "id": "rating-lists",
      "title": "Danh sách hệ số",
      "icon": "📊",
      "items": [
        {
          "title": "Danh sách FIDE",
          "content": "Nhập danh sách hệ số chính thức cho cờ tiêu chuẩn, cờ nhanh, và Blitz. Danh sách được cất giữ trong hệ thống và được dùng để tìm kiếm và tính hệ số.",
          "badges": [
            "FIDE Standard",
            "FIDE Rapid",
            "FIDE Blitz"
          ]
        },
        {
          "title": "Danh sách quốc gia",
          "content": "Nhập danh sách hệ số quốc gia (v. d., DWZ). Chúng cũng được dùng cho việc tìm kiếm và tính hệ số.",
          "badges": [
            "National"
          ]
        }
      ]
    },
    {
      "id": "mid-tournament-ratings",
      "title": "Cập nhật hệ số trong giải đấu",
      "icon": "🪜",
      "items": [
        {
          "title": "Hệ số khi bắt đầu được cố định (DWZ của giải)",
          "content": "Khi vòng 1 được tạo ra, hệ thống chụp hình hiện tại DWZ và Elo của mỗi kỳ thủ thành hệ số khi bắt đầu tại Start / đánh giá Giải đấu này chỉ được đọc hình ảnh này sau đó -- một danh sách hệ số mới sau này không thể thay đổi các cặp đấu hay bảng xếp hạng đã hoàn tất.",
          "badges": [
            "atStart",
            "Frozen"
          ]
        },
        {
          "title": "Cập nhật danh sách hệ số giữa giải",
          "content": "Các giải vô địch nửa năm của câu lạc bộ thường đạt 409 ổ khóa một lần đã bắt đầu. Khu nhà đó đã biến mất — bạn có thể làm lại danh sách DWZ / Elo. Chỉ hệ số hiện tại thay đổi; tại Start không động đến, và mỗi bản cập nhật được ghi nhận như là một cuộc thi đấu tranh luận (RATING FORA VIA LST).",
          "badges": [
            "DWZ Sync",
            "Audit"
          ]
        },
        {
          "title": "Sửa thủ công thông tin kỳ thủ",
          "content": "Việc chỉnh sửa trực tiếp qua hộp thoại « Sửa đổi kỳ thủ » cũng hoạt động ở giữa: tỷ lệ quốc gia và quốc tế có thể sửa đổi, tạiStart được bảo tồn. Một băng cờ thông tin bên trong hộp thoại cho thấy rõ điều này. Mỗi sự thay đổi thủ công được ghi nhận là sự thay đổi tự nhiên.",
          "badges": [
            "Audit"
          ]
        },
        {
          "title": "Cột kép và nhãn cảnh báo sắp xếp",
          "content": "Bảng này hiển thị hai cột — Bắt đầu và Hiện đại — với chỉ số Delta. Sắp xếp theo hệ số hiện tại hiển thị một cảnh báo con chip hổ phách rằng sắp xếp loại này không phải là tự phụ. Trong các vị trí, tỉ lệ hiện tại xuất hiện liên tiếp bên cạnh giá trị đóng băng ngay khi chúng phân chia.",
          "badges": [
            "Dual display",
            "Warning chip"
          ]
        },
        {
          "title": "Tạo lại số xuất phát — Vùng nguy hiểm",
          "content": "Trước khi vòng 1 / players/reort hoạt động ma sát. Để chuẩn bị hành động, cần phải xác nhận lại một lần (kiểu như Slug công cộng) — một cú va chạm tốc độ có chủ đích, vì việc tái tạo có thể gián tiếp làm nhiễu bảng điều khiển và phân phối màu từ các vòng đã chơi. Đối với định dạng theo lịch (Rund Robin, RR Team, WAM, knockout Team) hệ thống từ chối hành động một cách hoàn toàn với 409 — một trợ lý an toàn có sẵn (lib/reort-poly) mặc định là các loại giải đấu mới đến BLLED, do đó, một trường hợp bị lãng quên không bao giờ có thể âm thầm làm hỏng một nhánh đấu.",
          "badges": [
            "Slug confirm",
            "Fail-safe",
            "Audit"
          ]
        }
      ]
    },
    {
      "id": "pairing-engines",
      "title": "Chương trình xếp cặp",
      "icon": "🔀",
      "items": [
        {
          "title": "bbpPairings",
          "content": "Chương trình xếp cặp mặc định. Hoàn thành công việc chính thức của Hệ thống Hòa Lan (FUDE C.04). Chạy như một hệ nhị phân bên ngoài và được điều khiển thông qua tập tin TRF. Được giới thiệu cho tất cả các giải đấu tự do.",
          "badges": [
            "FIDE Dutch",
            "Default"
          ]
        },
        {
          "title": "JaVaFo",
          "content": "Chương trình xếp cặp thay thế. Có thể dùng làm hậu quả nếu không có máy bay.",
          "badges": [
            "Alternative"
          ]
        }
      ]
    },
    {
      "id": "tiebreak-systems",
      "title": "Hệ số phụ",
      "icon": "⚖️",
      "items": [
        {
          "title": "Cấu hình",
          "content": "Dưới 'Tie breakes' trong dàn xếp giải đấu, bạn có thể xác định các tiêu chuẩn phá vỡ tie trong thứ tự ưa thích của bạn. Thứ tự quyết định ưu tiên khi kỳ thủ được buộc vào điểm."
        },
        {
          "title": "Hệ số phụ cá nhân (25+)",
          "content": "Điểm, Buchholz, Buchholz Cut 1, Sonneborn-Berger, Điểm lũy tiến, FIDE Fine, Đối đầu trực tiếp, Điểm trận, Tổng rating đối thủ, Rating trung bình đối thủ, Performance, Điểm playoff, Điểm ván + vòng loại, Nhiều ván cầm quân Đen nhất, Số ván thắng nhiều hơn, Hệ thống Koya, Nhập thủ công, Hệ thống Arranz, Ván đấu giảm dần, Performance rating đệ quy, Performance đệ quy trung bình, Rating performance bỏ 2 kết quả, Tổng Buchholz biến thiên, Kết quả trong cùng nhóm điểm."
        },
        {
          "title": "Hệ số phụ đồng đội",
          "content": "Đối với các giải đấu đội: Team Match Points, Team Game Points, Team Buchholz, Team Sonneborn-Berger, Đội trực tiếp dẫn đầu.",
          "badges": [
            "Team"
          ]
        }
      ]
    },
    {
      "id": "round-management",
      "title": "Quản lý vòng đấu",
      "icon": "🔄",
      "items": [
        {
          "title": "Tạo vòng đấu và xếp cặp",
          "content": "Tạo các vòng mới và để chương trình xếp cặp tự động tạo các cặp đấu. Chương trình xem xét điểm, định vị màu và quy tắc."
        },
        {
          "title": "Nhập kết quả",
          "content": "Hãy nhập kết quả trực tiếp trên trang cặp đấu: Trắng thắng, Đen thắng, Hòa, Xử thua (Forfeit ( Trắng hay đen), Bye (, 1.5, hoặc 0 điểm), Double Forfeit, or Not Played."
        },
        {
          "title": "Hoàn tất và mở lại vòng đấu",
          "content": "Hoàn thành một vòng để mở khóa việc xếp cặp vòng tiếp theo. Nếu cần, bạn có thể mở lại vòng để sửa kết quả."
        },
        {
          "title": "Xếp cặp lại",
          "content": "Nếu một cặp không đúng, nó có thể hoàn toàn được tái tạo. Cảnh báo: kết quả nào đã nhập sẽ bị mất."
        },
        {
          "title": "Tự động xếp cặp các kỳ thủ còn lại",
          "content": "Hệ Thụy Sĩ: trước tiên xếp thủ công vài bàn trong trình chỉnh sửa (vd. trong vòng được tạo bằng 'Pair manually'), rồi nhấn 'Tự động xếp cặp phần còn lại'. Mọi bàn đầy đủ được giữ nguyên; công cụ xếp cặp cho tất cả kỳ thủ khác theo quy tắc thông thường (cặp bị cấm, bảo vệ câu lạc bộ, tăng tốc). Các lượt nghỉ đã yêu cầu được tôn trọng và kỳ thủ lẻ nhận lượt nghỉ. Các thay đổi chưa lưu sẽ được lưu trước."
        },
        {
          "title": "Loại trừ khỏi vòng",
          "content": "Kỳ thủ có thể bị loại ra khỏi những vòng cụ thể (v. d. vì vắng mặt). Họ sẽ nhận miễn đấu hoặc đơn giản là không được xếp cặp.",
          "badges": [
            "Exclusions"
          ]
        },
        {
          "title": "Lịch các vòng",
          "content": "Lên lịch ngày và giờ cho mỗi vòng. Lịch trình được hiển thị trên trang đấu trường và trong tổng quan giải đấu.",
          "badges": [
            "Schedule"
          ]
        }
      ]
    },
    {
      "id": "result-entry-modes",
      "title": "Chế độ nhập kết quả",
      "icon": "📝",
      "items": [
        {
          "title": "Trọng tài phê duyệt",
          "content": "Những kỳ thủ đang đệ trình kết quả, các phân tích và xác nhận chúng. Chế độ an toàn nhất cho các giải đấu chính thức.",
          "badges": [
            "Recommended"
          ]
        },
        {
          "title": "Cả hai xác nhận",
          "content": "Cả hai kỳ thủ phải xác nhận kết quả. Nếu có mâu thuẫn, thì người đó phải giải quyết một cuộc tranh chấp."
        },
        {
          "title": "Ghi nhận trực tiếp",
          "content": "Kết quả được chấp nhận ngay lập tức. Thích hợp cho các giải đấu thông thường hoặc các sự kiện nội bộ."
        },
        {
          "title": "Quản lý kết quả được báo",
          "content": "Dưới \"Sự từ chối phục tùng\", bạn có thể thấy tất cả các kết quả đã được gửi, xác nhận, và tranh cãi. Những sự sỉ nhục có thể được trọng tài giải quyết trực tiếp."
        }
      ]
    },
    {
      "id": "team-tournaments",
      "title": "Giải đấu đồng đội",
      "icon": "🏅",
      "items": [
        {
          "title": "Quản lý đội",
          "content": "Tạo một đội và phân kỳ thủ vào đội. Thứ tự bàn quyết định kỳ thủ nào đấu ở bàn nào.",
          "badges": [
            "Swiss Team",
            "RR Team"
          ]
        },
        {
          "title": "Cặp đấu theo bàn",
          "content": "Trong trận đấu đồng đội, các bàn của mỗi cặp đấu được tự động phân công. Kết quả được ghi theo từng bàn và kết quả của cả đội (điểm ván và điểm trận)."
        },
        {
          "title": "Tính điểm đồng đội",
          "content": "Bảng xếp hạng đội có thể được sắp xếp theo điểm trận (1/ 0 hoặc 3/1/ 0) và điểm ván. Có sẵn các hệ số phụ đồng đội giữa đội."
        }
      ]
    },
    {
      "id": "categories-prizes",
      "title": "Hạng mục và giải thưởng",
      "icon": "🎖️",
      "items": [
        {
          "title": "Nhóm tuổi (trẻ)",
          "content": "Tạo nhóm tuổi cho kỳ thủ trẻ (ví dụ U8, U10, U12). Kỳ thủ tự động được chỉ định dựa trên năm sinh.",
          "badges": [
            "AGE"
          ]
        },
        {
          "title": "Nhóm tuổi (cao tuổi)",
          "content": "Đối với kỳ thủ cao tuổi (ví dụ O50, O65), bạn có thể lập phân loại nhỏ nhất.",
          "badges": [
            "AGE_MIN"
          ]
        },
        {
          "title": "Hạng mục theo hệ số",
          "content": "Nhóm kỳ thủ theo khoảng hệ số (ví dụ U1400, U1800) để có bảng xếp hạng riêng cho từng hạng mục.",
          "badges": [
            "RATING"
          ]
        },
        {
          "title": "Hạng mục theo khối lớp",
          "content": "Ở giải đấu học đường, nhóm kỳ thủ theo lớp (ví dụ lớp 1–4 hoặc 5–7): một hạng mục lớp bao gồm khoảng từ lớp thấp nhất đến lớp cao nhất (tối đa 13). Kỳ thủ được xếp theo lớp đã nhập cho họ (ví dụ 5, 5a, Kl. 5 hoặc một khoảng như 3/4); kỳ thủ không có lớp nhận dạng được sẽ không thuộc hạng mục lớp nào.",
          "badges": [
            "GRADE"
          ]
        },
        {
          "title": "Cấu hình giải thưởng",
          "content": "Đặt giải thưởng cho từng thứ hạng của bảng xếp hạng chung — số tiền và cách các kỳ thủ đồng hạng chia nhau; danh sách giải thưởng sẽ trao giải (giải loại trực tiếp theo sơ đồ nhánh đấu, giải nhiều giai đoạn theo bảng xếp hạng cuối cùng). Giải hạng mục: trong 'Giải hạng mục', mỗi hạng mục (thẻ Loại) có giải 1, 2, …; giải được trao cho các kỳ thủ giỏi nhất của hạng mục trong cùng bảng xếp hạng và không được chia (hệ số phụ quyết định). 'Không nhận hai giải' (mặc định): kỳ thủ chỉ nhận một giải, giải cao hơn, nếu bằng tiền thì giải theo hạng; giải còn lại chuyển cho kỳ thủ kế tiếp. 'Đến đơn vị nguyên' làm tròn xuống các giải chia và trao các đơn vị còn dư mỗi người một cho các kỳ thủ xếp hạng cao hơn. Giải đồng đội không trao giải hạng mục."
        }
      ]
    },
    {
      "id": "registration-management",
      "title": "Quản lý đăng ký",
      "icon": "📋",
      "items": [
        {
          "title": "Quản lý đăng ký trực tuyến",
          "content": "Dưới 'Sự tái thiết', bạn có thể thấy tất cả đăng ký trực tuyến. Bạn có thể chấp nhận hoặc từ chối từng cá nhân hoặc một cách quá đáng.",
          "badges": [
            "Approve",
            "Reject",
            "Bulk"
          ]
        },
        {
          "title": "Bật/tắt đăng ký",
          "content": "Trong cuộc thi đấu, bạn có thể bật/tắt đăng ký trực tuyến. Khi bật, đường dẫn đăng ký xuất hiện trên trang đấu trường."
        }
      ]
    },
    {
      "id": "publishing",
      "title": "Công bố",
      "icon": "🌐",
      "items": [
        {
          "title": "Công bố một giải đấu",
          "content": "Sử dụng phiên bản để công khai xem trận đấu của bạn. Chừng nào một giải đấu chưa được xuất bản, thì chỉ có thể nhìn thấy người sử dụng đăng nhập."
        },
        {
          "title": "Slug công khai",
          "content": "Gán một con sên có thể đọc được cho một địa chỉ URL sạch (v. d., / Public/tournaments/club-championship-26). Nếu không có slug, ID nội bộ được sử dụng."
        },
        {
          "title": "Những gì được công khai?",
          "content": "Bảng xếp hạng, cặp đấu, bảng chéo, danh sách kỳ thủ, và lịch thi đấu các vòng. Còn tùy chọn đăng ký trực tuyến và cổng ra vào."
        },
        {
          "title": "Thông báo đẩy cho kỳ thủ",
          "content": "Kỳ thủ, phụ huynh và huấn luyện viên có thể dùng “Thông báo cho tôi” trên trang giải đấu công khai để được báo khi một vòng được xếp cặp. Bạn không cần làm gì: không có bước công bố riêng, thông báo được gửi đi vài giây sau khi lưu vòng đấu. Bản xem trước cặp đấu không gửi gì; giải đấu chưa công bố và bản sao thử nghiệm không bao giờ gửi gì. Khi bạn thay đổi cặp đấu, chỉ những kỳ thủ bị ảnh hưởng nhận thông báo “thay đổi”; khi bạn xóa một vòng, các kỳ thủ của vòng đó nhận tin cặp đấu đã bị rút lại. Bạn không thấy ai đang theo dõi — các đăng ký đều ẩn danh. Sau khi khôi phục bản sao lưu, mọi người phải theo dõi lại. Nút chỉ xuất hiện khi đơn vị vận hành trang đã thiết lập thông báo đẩy."
        }
      ]
    },
    {
      "id": "reports-exports",
      "title": "Báo cáo và xuất dữ liệu",
      "icon": "🖨️",
      "items": [
        {
          "title": "Bảng chéo",
          "content": "Tạo ra các bản in đã sẵn sàng với tất cả kết quả. Lý tưởng để đăng tải tại địa điểm và các trang web của câu lạc bộ."
        },
        {
          "title": "Thống kê",
          "content": "Số liệu chiến đấu với tổng quát phân phối kết quả, diễn biến hệ số và các số liệu khác."
        },
        {
          "title": "Bố cục báo cáo tùy chỉnh",
          "content": "Tạo và lưu bố trí cột riêng cho báo cáo. Chọn những cột nào (tên, câu lạc bộ, hệ số, điểm, hệ số phụ, v.v.) xuất hiện theo thứ tự nào.",
          "badges": [
            "Custom Layouts"
          ]
        },
        {
          "title": "Xuất Excel",
          "content": "Xuất danh sách kỳ thủ, bảng xếp hạng và kết quả thành tệp Excel."
        }
      ]
    },
    {
      "id": "kiosk-setup",
      "title": "Thiết lập kiosk (màn hình phòng thi đấu)",
      "icon": "📺",
      "items": [
        {
          "title": "Trang thiết lập",
          "content": "Tại / công chúng/kiosk/<slug>/ setup có một dạng thức công cộng mà xây dựng địa chỉ Mạng kiosk: hộp chọn xem (cặp đấu, bảng xếp hạng, kết quả mới nhất, bảng chéo, nhánh đấu KO, bảng xếp hạng nhóm), xoay trên/off, khoảng (5–600 s), tiêu đề tự chọn, và địa chỉ URL bên ngoài conbed. Mở địa chỉ URL trong thẻ tab mới để chạy toàn màn hình.",
          "badges": [
            "Setup",
            "Stateless"
          ]
        },
        {
          "title": "Tham số URL",
          "content": "Cấu hình nằm hoàn toàn trong tham số truy vấn — không cần dòng nào trong DB. Ví dụ: /public/kiosk/<slug>?views=pairings,standings,latest&rotate=1&interval=30&submit=1. Bạn có thể lưu một URL cho mỗi TV (ví dụ Sảnh A: xếp cặp + bảng xếp hạng; Sảnh B: nhánh đấu KO + iframe nhà tài trợ).",
          "badges": [
            "Query params"
          ]
        },
        {
          "title": "Kỳ thủ nhập kết quả (submit=1)",
          "content": "Đối với các giải đấu riêng lẻ, « submit=1 » cho phép một hộp thoại tap- tìm kiếm. Kỳ thủ gõ tên, xem cặp và báo cáo kết quả. Các vùng đất phục tùng trong /tournaments/<id>/results với phù hiệu 'Kiosk', chờ bạn chấp nhận. Các giải đấu của đội sẽ chỉ được xem ở Kiosk.",
          "badges": [
            "Tap-to-submit",
            "Pending"
          ]
        },
        {
          "title": "Nhúng trang bên ngoài",
          "content": "Bạn có thể xoay các trang web tùy ý giữa các ô xem giải đấu (các trang, thời gian biểu, giấy ủy nhiệm). Chúng được gắn với nhau như những khung hình - một số trang web chặn thông qua X-Frame-Options/CP, mà bề mặt hiển thị vào thời gian chạy."
        },
        {
          "title": "Làm mới",
          "content": "Các thăm dò kiosk dữ liệu mỗi giây « liên tục » trong nền. Kết quả và cặp mới xuất hiện tự động mà không có phần cập nhật bằng tay."
        }
      ]
    },
    {
      "id": "dwz-trf-export",
      "title": "Xuất DWZ, TRF & SWT",
      "icon": "📤",
      "items": [
        {
          "title": "Xuất DWZ (XML Wertungsportal)",
          "content": "Xuất giải đấu dưới dạng tệp giải đấu DWZ (lược đồ DSB_DWZ_TournamentReport 2.5) để báo cáo lên Wertungsportal của Liên đoàn Cờ vua Đức (DSB). Tệp chứa tất cả dữ liệu kỳ thủ và các ván đấu ở định dạng chính thức và khả dụng cho mọi loại giải đấu.",
          "badges": [
            "DSB",
            "Wertungsportal"
          ]
        },
        {
          "title": "Xuất TRF",
          "content": "Xuất ra trong định dạng TRF (Tập tin Báo cáo Tournament) cho việc tính hệ số FIDE. Định dạng chuẩn cho các giải đấu quốc tế.",
          "badges": [
            "FIDE",
            "TRF"
          ]
        },
        {
          "title": "Xuất SWT (SwissChess, thử nghiệm)",
          "content": "Xuất giải đấu thành tệp SwissChess .SWT để tiếp tục trong SwissChess hoặc nộp từ đó: giải cá nhân và đồng đội theo hệ Thụy Sĩ và vòng tròn; giải WAM được tải xuống dưới dạng ZIP với một tệp .SWT cho mỗi bảng, còn giải nhiều giai đoạn cung cấp một tệp cho mỗi giai đoạn hệ Thụy Sĩ hoặc vòng tròn. Giải loại trực tiếp không được xuất. Tính năng xuất đang thử nghiệm: cho đến nay mới chỉ được kiểm tra bằng cách nhập lại, chưa được kiểm tra trong chính SwissChess. Trước khi tải xuống, một hộp thoại cho biết những gì đã bị rút gọn hoặc bỏ qua — hãy mở tệp trong SwissChess và kiểm tra danh sách, bảng chéo và kết quả trước khi dựa vào nó.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        }
      ]
    },
    {
      "id": "backup-utilities",
      "title": "Sao lưu và tiện ích",
      "icon": "🛠️",
      "items": [
        {
          "title": "Sao lưu giải đấu",
          "content": "Tạo bản sao lưu hoàn toàn của giải đấu như một tập tin. Bao gồm tất cả kỳ thủ, vòng đấu, cặp đấu và kết quả."
        },
        {
          "title": "Nhân bản giải đấu",
          "content": "Tạo bản sao của một giải đấu có sẵn với mọi thiết lập và kỳ thủ, nhưng không có ván. Lý tưởng cho các giải định kỳ. Bản sao thử nghiệm cũng có thể mang theo các ván và kết quả, để thử nghiệm mà không động đến bản gốc."
        },
        {
          "title": "Chuyển đổi thể thức giải đấu",
          "content": "Chuyển một giải đấu sang thể thức khác cùng nhóm — cá nhân hoặc đồng đội (ví dụ Swiss → Round Robin). Trước ván 1, toàn bộ giải được chuyển đổi. Sau khi đã đấu một số ván, các ván đã đấu được giữ lại và ván tiếp theo được xếp cặp theo hệ thống mới; thể thức loại trực tiếp được thêm làm giai đoạn mới sau một lần chọn lọc. Những chuyển đổi không thể thực hiện (ví dụ từ giải loại trực tiếp hoặc sang WAM) bị từ chối kèm giải thích và cách khắc phục."
        },
        {
          "title": "Tách giải đấu",
          "content": "Chia giải đấu thành nhiều giải khác nhau — ví dụ, theo nhóm hoặc nhóm. Có ích cho các giải đấu với các hạng khác nhau.",
          "badges": [
            "Split"
          ]
        }
      ]
    },
    {
      "id": "wam-tournaments",
      "title": "Giải đấu WAM",
      "icon": "🎯",
      "items": [
        {
          "title": "Phân nhóm",
          "content": "Trong WAM, bạn lần đầu tiên chia các lĩnh vực thành các nhóm. Hộp thoại « Nhóm ký hiệu » cung cấp sự phân phối ngẫu nhiên, rắn. Kích cỡ nhóm tự động cân bằng.",
          "badges": [
            "Serpentine",
            "Sequential",
            "Random"
          ]
        },
        {
          "title": "Diễn tiến",
          "content": "Một giải WAM diễn ra theo các giai đoạn: chia bảng → vòng tròn trong từng bảng (toàn bộ lịch thi đấu cùng lúc) → tùy chọn giai đoạn loại trực tiếp → xếp hạng chung cuộc. Loại trực tiếp là một giai đoạn riêng, có cặp đấu, kết quả và thẻ bảng xếp hạng riêng."
        },
        {
          "title": "Bảng xếp hạng nhóm",
          "content": "Mỗi nhóm có một vị trí riêng với điểm và điểm bùng phát. Trang công cộng của giải đấu làm cho tất cả các bảng nhóm cùng một lúc, và xếp hạng cuối cùng hợp nhất chúng theo các quy tắc được cấu hình."
        },
        {
          "title": "Giai đoạn loại trực tiếp trong WAM",
          "content": "Khi các vòng đấu bảng đã xong, hãy chuyển WAM sang thể thức loại trực tiếp ở trang tổng quan; các vòng bảng chưa đấu sẽ bị xóa sau khi bạn xác nhận. Mỗi bảng có cùng số kỳ thủ đi tiếp (tối đa bằng số kỳ thủ còn thi đấu của bảng nhỏ nhất), nhất bảng trước, được xếp chéo giữa các bảng: với hai bảng, A1 gặp B2 và B1 gặp A2. Với số bảng chẵn, hai kỳ thủ cùng bảng không bao giờ gặp nhau ở vòng loại trực tiếp đầu tiên; với số bảng lẻ thì có thể. Nhánh đấu được ghép như mọi giải loại trực tiếp (loại đơn hoặc loại kép); các kỳ thủ không đi tiếp được xếp trong bảng xếp hạng cuối cùng theo thứ hạng trong bảng."
        }
      ]
    },
    {
      "id": "knockout-tournaments",
      "title": "Giải đấu loại trực tiếp",
      "icon": "🥇",
      "items": [
        {
          "title": "Xếp hạt giống và tạo nhánh đấu",
          "content": "Đối với một giải đấu loại trực tiếp, bạn chọn cách xếp hạt giống (theo hệ số, ngẫu nhiên hoặc thủ công). Nhánh đấu được tạo ra từ đó -- đối với những cánh đồng không có hai năng lượng, theo chiều dài 1. Loại trực tiếp đồng đội cũng được hỗ trợ.",
          "badges": [
            "Knockout",
            "Knockout Team"
          ]
        },
        {
          "title": "Đi tiếp",
          "content": "Sau mỗi vòng người chiến thắng tiến vào vòng tiếp theo. Đối với nhóm knockout Team, kết quả của nhóm (điểm ván hoặc điểm trận, tùy thuộc vào cấu hình) tiến bộ."
        },
        {
          "title": "Trận tranh hạng ba",
          "content": "Có thể bật trận tranh hạng ba giữa hai kỳ thủ thua bán kết. Trận này được xếp cặp đồng thời với trận chung kết và được tính vào bảng xếp hạng cuối cùng.",
          "badges": [
            "Optional"
          ]
        }
      ]
    },
    {
      "id": "collaborator-permissions",
      "title": "Cộng tác viên và quyền hạn",
      "icon": "🤝",
      "items": [
        {
          "title": "Mời cộng tác viên",
          "content": "Bạn có thể mời những người khác hợp tác trong giải đấu của bạn. Màn hình thiết lập hiển thị một danh sách cộng tác với các huy hiệu. Việc tìm kiếm hỗ trợ sự trì hoãn nên có thể tìm thấy mọi trọng tài ngay cả trong các ngân hàng lớn hơn.",
          "badges": [
            "Collaborators"
          ]
        },
        {
          "title": "Quyền FULL",
          "content": "Với sự cho phép cao độ, một cộng tác viên có thể làm tất cả những gì bạn có thể làm: thay đổi các cuộc thi đấu, cấu hình sự chia rẽ, mời thêm những người cộng tác.",
          "badges": [
            "FULL"
          ]
        },
        {
          "title": "Quyền OPERATIONS",
          "content": "Các báo chí cho phép một cộng tác viên điều hành giải đấu trực tiếp - tạo ra các vòng, nhập kết quả, thêm kỳ thủ, quản lý đăng ký, chạy kiểm tra - mà không thay đổi các tổ chức của giải đấu. Lý tưởng cho trọng tài phó trong ngày thi đấu.",
          "badges": [
            "OPERATIONS"
          ]
        }
      ]
    },
    {
      "id": "swt-import-update",
      "title": "Nhập và cập nhật từ tệp SwissChess",
      "icon": "🔄",
      "items": [
        {
          "title": "Tệp nào?",
          "content": "Tệp giải đấu (.SWT) như SwissChess lưu trong thư mục của giải đấu, không phải tệp .SWK, .TMP hay .BAK. Bản sao lưu vòng đấu (.R01, .R02, …) dùng được nếu đổi tên thành .SWT. Giải Thụy Sĩ và vòng tròn cá nhân, Thụy Sĩ đồng đội và vòng tròn đồng đội; không có tệp loại trực tiếp; tối đa 2 MiB. Hỗ trợ tệp của SwissChess 8; tệp có cấu trúc khác bị từ chối kèm giải thích (tìm thấy gì, ở đâu: vòng, bàn, kỳ thủ; cần tệp nào và phải làm gì), không bao giờ bị đọc sai.",
          "badges": [
            "SwissChess",
            "SWT"
          ]
        },
        {
          "title": "Cập nhật giải đấu từ tệp của nó",
          "content": "Nếu bạn điều hành giải đấu trong SwissChess, hãy tải tệp .SWT lên sau mỗi lần xếp cặp hoặc nhập kết quả bằng “Cập nhật từ SWT” (tổng quan giải đấu, hoặc phía trên các cặp đấu): giải đấu trở thành bản sao của tệp. Trước khi có gì được ghi, hộp thoại hiển thị mọi thay đổi: kỳ thủ được nhận diện, thêm, xóa, rút lui, các vòng và kết quả thay đổi. Kỳ thủ được khớp từng người: FIDE ID, ID cá nhân DSB (PKZ), ZPS và số thành viên, tên cùng ngày sinh, tên duy nhất; không bao giờ đoán. Kỳ thủ được nhận diện giữ nguyên liên kết hồ sơ, check-in và đăng ký; cài đặt của giải đấu (tên, hệ số phụ, chế độ hiển thị, sự kiện) được giữ nguyên. Bản sao lưu “Trước khi cập nhật SWT” được lưu trước và khôi phục lại được mọi thứ.",
          "badges": [
            "SwissChess",
            "Mirror"
          ]
        },
        {
          "title": "Khi cập nhật bị từ chối hoặc cần xác nhận",
          "content": "Bị từ chối (không có gì thay đổi, thông báo chỉ rõ các dòng): hai kỳ thủ trùng tên và không có FIDE ID, PKZ hay ngày sinh, một ID xuất hiện hai lần, hai đội trùng tên, tệp thuộc loại khác (cá nhân thay vì đồng đội, số bàn khác), giải loại trực tiếp, WAM hoặc nhiều giai đoạn. Cần xác nhận (một lần): lần cập nhật đầu tiên của giải không được tạo từ tệp, giải đã kết thúc, tệp có ít kỳ thủ được nhận diện, tệp cũ hơn dữ liệu đã nhập ở đây, và việc xóa kỳ thủ có tài khoản, đăng ký hoặc check-in. Mẹo: hãy đặt cho kỳ thủ FIDE ID, PKZ hoặc ngày sinh trong SwissChess, khi đó mỗi lần tải lên đều nhận diện được họ một cách chắc chắn.",
          "badges": [
            "Explained"
          ]
        }
      ]
    },
    {
      "id": "trf-import-tournament",
      "title": "Tạo giải đấu từ TRF",
      "icon": "📥",
      "items": [
        {
          "title": "Nhập TRF của FIDE",
          "content": "Hộp thoại nhập cảng TRF cho phép bạn tạo một giải đấu hoàn chỉnh từ một tập tin báo cáo tài chính (Tournament Report) — gồm kỳ thủ, vòng đấu, cặp đấu và kết quả. Có ích cho việc tiếp tục một giải đấu bắt đầu bằng một công cụ khác, hoặc nhập khẩu một giải đấu lưu trữ để phân tích. Tệp SwissChess .SWT cũng có thể được nhập trực tiếp bằng 'Nhập SWT' trên trang giải đấu: giải cá nhân và đồng đội theo hệ Thụy Sĩ và vòng tròn (tệp bảng WAM được nhập thành giải vòng tròn), không có tệp loại trực tiếp; cài đặt hệ số phụ không được lấy từ tệp, còn cách tính điểm đồng đội được đọc từ tệp nếu tệp có ghi, nếu không sẽ mặc định là điểm trận 2-1-0.",
          "badges": [
            "FIDE",
            "TRF",
            "Import"
          ]
        },
        {
          "title": "Trạng thái suy ra từ các vòng",
          "content": "Các giải đấu được nhập giờ nhận đúng trạng thái thay vì lúc nào cũng là 'SETUP': đã đấu hết các vòng → COMPLETED, một số vòng → IN_PROGRESS, chưa vòng nào → SETUP. Nếu một giải đã kết thúc mà không có ngày kết thúc, ngày này sẽ được điền bù từ ngày bắt đầu — nếu không, các giải đã kết thúc được nhập từ TRF sẽ lặng lẽ biến mất khỏi trang chủ công khai.",
          "badges": [
            "Auto-status"
          ]
        },
        {
          "title": "Định dạng ngày kiểu Đức (DD.MM.YYYY)",
          "content": "Người nhập khẩu bây giờ cũng nhận ra định dạng chấm Đức 'DD.MM.YYYY' được sử dụng bởi Thụy Sĩ- Chunes trong tập tin TRF — không chỉ ISO ngày tháng.",
          "badges": [
            "Swiss-Chess"
          ]
        }
      ]
    },
    {
      "id": "arbiter-profile",
      "title": "Hồ sơ trọng tài công khai",
      "icon": "🪪",
      "items": [
        {
          "title": "Trang hồ sơ /public/arbiters/…",
          "content": "Tùy chọn thiết lập một hồ sơ phân loại công khai: danh sách các giải đấu bạn đã chỉ đạo, thống kê, thương hiệu và kết nối xã hội. Khả năng được mặc định cho cá nhân — bạn cố tình chọn từ / ac Count/ accrition.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Nhận các bí danh TRF",
          "content": "Hàng nhập khẩu TRF thu thập những cái tên đứng đầu như mục AbiterAlias — mỗi biến thể vỏ bọc. Xác nhận bí danh trong hồ sơ của anh và tất cả các giải đấu trùng khớp được kết hợp dưới danh tính của anh.",
          "badges": [
            "Hybrid identity"
          ]
        },
        {
          "title": "Trang tạm cho các tên chưa được nhận",
          "content": "Bí danh không được xác định vẫn nhận được một trang bìa công cộng nhẹ có tên « Hồ sơ CTA » nên hệ thống có thể duyệt ngay cả trước khi thiết lập hồ sơ."
        },
        {
          "title": "Cài đặt hồ sơ (/account/profile)",
          "content": "là nơi bạn quản lý tầm nhìn, ốc sên, danh tính, thương hiệu (logo, màu sắc giọng nói), liên kết xã hội, và danh sách các bộ phận ArbiterAlias của bạn. Đường Slug là độc nhất — bề mặt xung đột là 409 'Slug Taken'."
        },
        {
          "title": "API và nguồn tin công khai",
          "content": "Mỗi trọng tài công khai hệ thống trí tuệ công cộng (các cuộc họp mặt, thống kê) cộng với hệ thống cấp dữ liệuiCal và RSS, sẵn sàng nhúng vào các trang web hoặc đăng ký theo lịch.",
          "badges": [
            "iCal",
            "RSS"
          ]
        }
      ]
    },
    {
      "id": "danger-zone",
      "title": "Vùng nguy hiểm (Đặt lại và xóa)",
      "icon": "💣",
      "items": [
        {
          "title": "Ai có thể làm gì?",
          "content": "Đặt lại và xoá chỗ ngồi ở cuối trang /dit và chỉ người chủ mới thấy được — những người hợp tác với ERL không thể kích hoạt họ. Cả hai hành động đều cần đánh máy chính xác; máy chủ kiểm tra lại con sên trước khi biến đổi.",
          "badges": [
            "OWNER-only",
            "Slug-confirm"
          ]
        },
        {
          "title": "Đặt lại: bỏ toàn bộ phần thi đấu",
          "content": "Đặt lại một bản sao tự động trước, sau đó giao dịch thả tất cả các vòng (cặp đấu, bàn, loại trừ, kết quả được báo), cặp bị cấm, đăng ký xe, kiểm tra và các dấu hiệu kết nối ma thuật. Kỳ thủ, đội, thành viên và mọi bàn tập thể được giữ. Tình hình trở lại với SetUP.",
          "badges": [
            "Reset",
            "Backup"
          ]
        },
        {
          "title": "Xóa: xóa sạch mọi thứ",
          "content": "Xóa toàn bộ giải đấu. Trước khi có thể xác nhận bạn phải tải xuống một bản sao của JSON — cuộc thi đã bị treo ngược và nếu không bạn sẽ phải làm thế. Hộp thoại cho thấy một bản tóm tắt ảnh hưởng cụ thể ('7 vòng, 254 ván, 64 kỳ thủ sẽ bị xóa bỏ).",
          "badges": [
            "Delete"
          ]
        },
        {
          "title": "Cảnh báo khi tắt sao lưu tự động",
          "content": "Nếu bạn tự động lùi lại, hộp thoại đặt lại gọi rõ ràng: bạn vẫn có thể tiếp tục, nhưng sự lựa chọn có ý thức."
        }
      ]
    },
    {
      "id": "stage-pipeline",
      "title": "Giải đấu nhiều giai đoạn: xây dựng chuỗi giai đoạn",
      "icon": "🔗",
      "items": [
        {
          "title": "Giai đoạn là gì?",
          "content": "Một giải đấu có thể bao gồm nhiều giai đoạn liên tiếp - ví dụ như vòng loại Thụy Sĩ, sau đó là trận chung kết loại trực tiếp. Nó vẫn là một giải đấu với một địa chỉ công cộng; các vòng đấu, các cặp đấu và bảng xếp hạng thuộc về giai đoạn riêng của chúng. Các giải đấu cổ điển không bị ảnh hưởng: nội bộ họ có đúng một giai đoạn. Có thể có tới tám giai đoạn.",
          "badges": [
            "1 tournament",
            "max. 8 stages"
          ]
        },
        {
          "title": "Tạo chuỗi giai đoạn trong trình hướng dẫn",
          "content": "Bước loại của trình hướng dẫn cung cấp thẻ 'Nhiều giai đoạn'. Sau đó, trình tạo giai đoạn sẽ xuất hiện: một thẻ cho mỗi giai đoạn có tên, hệ thống, số vòng và khối cấu hình có thể thu gọn, có thể sắp xếp lại bằng cách kéo và thả. Mọi thẻ ngoại trừ thẻ cuối cùng đều có một dải chuyển tiếp; cái cuối cùng được gắn huy hiệu là thứ hạng cuối cùng.",
          "badges": [
            "Wizard",
            "Drag and drop"
          ]
        },
        {
          "title": "Mẫu",
          "content": "Ba mẫu điền vào trình tạo chỉ bằng một cú nhấp chuột: 'Vòng loại + trận chung kết' (Thụy Sĩ là vòng loại, sau đó là loại trực tiếp), 'Nhóm + loại trực tiếp' (các nhóm thi đấu vòng tròn, các đội trưởng sẽ vào vòng loại trực tiếp) và 'Giải đấu xếp hạng' (Thụy Sĩ, sau đó là một nhánh đấu phân định mọi thứ hạng). Mọi thứ vẫn có thể chỉnh sửa sau đó.",
          "badges": [
            "3 templates"
          ]
        },
        {
          "title": "Trợ lý gợi ý",
          "content": "Nhập số lượng kỳ thủ hoặc đội dự kiến — tùy chọn các vòng có sẵn làm ngân sách — và trợ lý đề xuất cách phân chia phù hợp, ví dụ: 'x vòng Thụy Sĩ, sau đó loại trực tiếp với người đứng đầu n'. 'Áp dụng' biến đề xuất thành các giai đoạn; 'Bỏ qua' loại bỏ nó."
        },
        {
          "title": "Hệ thống mỗi giai đoạn",
          "content": "Có thể chọn cho mỗi giai đoạn: hệ Thụy Sĩ, vòng tròn (tùy chọn chia thành 2 đến 26 bảng, tùy chọn hai lượt), loại trực tiếp, nhánh xếp hạng, cùng các biến thể đồng đội: Thụy Sĩ đồng đội, vòng tròn đồng đội và loại trực tiếp đồng đội. Quy tắc: giai đoạn đồng đội và cá nhân không được nối tiếp trực tiếp nhau, nhánh xếp hạng không thể là giai đoạn đầu tiên và hiện chỉ dành cho giải cá nhân. WAM không có ở đây: giải WAM có giai đoạn loại trực tiếp khi bạn chuyển nó sang loại trực tiếp sau khi các vòng bảng đã đấu xong (xem Giải WAM).",
          "badges": [
            "Individual",
            "Team"
          ]
        },
        {
          "title": "Quy tắc chuyển tiếp theo từng giai đoạn",
          "content": "Mọi giai đoạn trừ giai đoạn cuối đều cần một quy tắc chuyển tiếp: bao nhiêu người đi tiếp ('K đầu', ít nhất 2, hoặc 'K đầu mỗi bảng', ít nhất 1 mỗi bảng) và họ được xếp hạt giống ở giai đoạn sau thế nào — 'giữ thứ hạng', 'đan chéo các bảng (rắn)', 'bản đồ hạt giống cố định' hoặc 'thủ công khi đóng'. Giai đoạn chia bảng phải dùng 'K đầu mỗi bảng'. Giai đoạn loại trực tiếp nhận bất kỳ số người đi tiếp nào: các hạt giống cao nhất được miễn đấu đến lũy thừa của hai kế tiếp. Chỉ nhánh xếp hạng đặt 'từ chối và báo cáo' mới cần lũy thừa của hai — trừ khi quy tắc hòa điểm là 'tất cả người bằng điểm đều đi tiếp'.",
          "badges": [
            "Top K",
            "Seeding"
          ]
        },
        {
          "title": "Chuỗi giai đoạn bị khóa khi đã có vòng 1",
          "content": "Các giai đoạn có thể được tạo, sắp xếp lại và xóa trong khi giải đấu đang được thiết lập và chưa có vòng nào được tạo; sau đó đường ống bị khóa. Hệ thống ghép nối của một giai đoạn là bất biến trong mọi trường hợp và giai đoạn còn lại cuối cùng không thể bị xóa. Trình xây dựng xác thực liên tục và gắn cờ các vấn đề trên thẻ gây ra chúng.",
          "badges": [
            "Setup lock"
          ]
        }
      ]
    },
    {
      "id": "stage-transitions",
      "title": "Giải đấu nhiều giai đoạn: chuyển tiếp và xếp hạng chung cuộc",
      "icon": "🏁",
      "items": [
        {
          "title": "Thanh tiến trình giai đoạn",
          "content": "Trang ghép nối hiển thị một bước với mỗi giai đoạn, trạng thái của nó (đang chờ xử lý, đang hoạt động, đã hoàn thành), số vòng đã chơi và huy hiệu playoff nếu có. Các vòng chỉ được tạo trong giai đoạn hoạt động; các điều khiển thế hệ bị ẩn trên tab của các giai đoạn khác."
        },
        {
          "title": "Xác nhận người đi tiếp",
          "content": "Khi một giai đoạn đã được diễn ra, 'Đóng giai đoạn → xem xét tiến bộ' sẽ xuất hiện. Hộp thoại hiển thị bảng với đường cắt, vòng loại và những người tham gia bị loại, tiebreak đã quyết định, cộng với bảng xếp hạng hoặc vòng đầu tiên của giai đoạn tiếp theo. Chỉ sau khi 'Xác nhận thăng tiến' mới có thể tạo vòng tiếp theo. Nếu bảng xếp hạng thay đổi trong thời gian chờ đợi, bản xem trước sẽ tải lại và phải được xác nhận lại.",
          "badges": [
            "Preview",
            "Confirmation"
          ]
        },
        {
          "title": "Đồng điểm tại ngưỡng đi tiếp",
          "content": "Ba chính sách có thể định cấu hình: 'quyết định tiebreak' (mặc định — nếu mọi tiebreak đều bằng nhau, bạn sẽ tự chọn vòng loại), 'offoff' (một giai đoạn playoff được chèn vào) và 'tất cả những người tham gia hòa nhau sẽ tiến lên' (nhánh đấu được bù bằng các lượt miễn đấu cho đến lũy thừa tiếp theo của hai). Những người tham gia đã rút lui không bao giờ tiến bộ; những người tham gia hoạt động tiếp theo sẽ di chuyển lên và hộp thoại thông báo như vậy.",
          "badges": [
            "Tiebreak",
            "Playoff",
            "All advance"
          ]
        },
        {
          "title": "Giai đoạn đấu phụ",
          "content": "Trận đấu loại trực tiếp giữa chính xác hai người tham gia được tạo ra như một vòng loại trực tiếp và do đó sẽ rơi vào chuỗi tiebreak loại trực tiếp được định cấu hình nếu nó hòa; ba người tham gia trở lên chơi vòng tròn một lượt. Những người vượt qua vòng loại đã được quyết định sẽ được ghi vào giai đoạn tiếp theo ngay lập tức và những người chiến thắng trong trận playoff sẽ được thêm vào sau đó. Nếu một số nhóm bị ràng buộc ở ranh giới của chính họ cùng một lúc thì chỉ có thể lựa chọn thủ công; vòng loại trực tiếp đồng đội có đúng hai đội.",
          "badges": [
            "2 = knockout",
            "3+ = round-robin"
          ]
        },
        {
          "title": "Chọn thủ công, mở lại, nhật ký kiểm tra",
          "content": "Bạn cũng có thể đặt vòng loại bằng tay trong hộp thoại; lựa chọn sai lệch so với thứ tự đã tính toán sẽ được xác nhận một lần nữa và được ghi lại bằng tên của bạn. 'Giai đoạn mở lại' hoàn tác việc kết thúc - những người vượt qua vòng loại đã được xác nhận sẽ bị loại bỏ và giai đoạn tiếp theo sẽ mất danh sách. Điều đó chỉ có tác dụng khi giai đoạn tiếp theo (hoặc vòng loại trực tiếp được chèn vào) chưa có vòng đấu. Cả hai hành động đều xuất hiện trong nhật ký hoạt động dưới dạng 'giai đoạn đã đóng'/'giai đoạn được mở lại'.",
          "badges": [
            "Audit",
            "Reopen"
          ]
        },
        {
          "title": "Vòng xếp hạng",
          "content": "Một nhánh đấu xếp hạng phân định mọi thứ hạng thay vì chỉ người chiến thắng: những người thua cuộc tiếp tục chơi ở những vị trí thấp hơn, các vòng đấu được gắn nhãn 'vòng xếp hạng n' và các trận đấu riêng lẻ được đọc như 'trận đấu cho vị trí thứ 5'. Nó cần một trường lũy ​​thừa hai — trong trình tạo, bạn chọn giữa 'Bù bằng miễn đấu' và 'Từ chối và báo cáo'. Các lượt miễn đấu dành cho những hạt giống hàng đầu."
        },
        {
          "title": "Hiển thị giai đoạn, xếp hạng chung cuộc và xuất dữ liệu",
          "content": "Trang giải đấu công khai, các cặp đấu và bảng chéo đều có một dải tab giai đoạn; vòng đấu loại trực tiếp hiển thị nhánh đấu thay vì bảng chéo. Sau khi giai đoạn cuối cùng hoàn thành, tab 'Xếp hạng cuối cùng' sẽ hợp nhất mọi giai đoạn: ai có thứ hạng cao hơn những người bị loại trước đó. Bản xuất Excel ghi một trang cho mỗi giai đoạn cộng với một trang tổng thể (với biểu ngữ xếp hạng một phần trong khi giải đấu vẫn đang diễn ra). TRF16 chỉ có thể thực hiện một giai đoạn trên mỗi tệp, do đó, tổng quan về giải đấu hiển thị một nút TRF cho mỗi giai đoạn có thể xuất (chỉ các giai đoạn Thụy Sĩ và vòng tròn tính điểm - không có giai đoạn loại trực tiếp, xếp hạng hoặc vòng loại trực tiếp). Ngược lại, việc xuất DWZ bao gồm toàn bộ giải đấu ở tất cả các giai đoạn.",
          "badges": [
            "Excel",
            "TRF16",
            "DWZ"
          ]
        }
      ]
    },
    {
      "id": "knockout-variants",
      "title": "Các biến thể loại trực tiếp: loại kép và đấu phụ",
      "icon": "🌳",
      "items": [
        {
          "title": "Loại trực tiếp đơn và loại kép",
          "content": "Trong 'Cài đặt loại trực tiếp', bạn chọn thể thức nhánh đấu: loại trực tiếp đơn hoặc loại kép. Trong loại trừ kép, một người thua ở nhánh thắng sẽ rơi xuống nhánh thua và chỉ bị loại sau thất bại thứ hai; Những người thua ở vòng thắng sẽ gặp những người thắng ở vòng thua tương ứng nên không có trận tái đấu ngay lập tức. Loại trực tiếp kép chưa áp dụng cho loại trực tiếp đồng đội - cài đặt có thể được lưu nhưng việc tạo vòng 1 sau đó sẽ bị từ chối.",
          "badges": [
            "Single",
            "Double",
            "Team: single only"
          ]
        },
        {
          "title": "Chế độ chung kết tổng",
          "content": "Chỉ loại trực tiếp hai lần: với 'trận chung kết đơn (không đặt lại)', người chiến thắng trong trận chung kết tổng sẽ thắng giải đấu ngay cả khi đến từ nhánh thua. Với 'đấu lại chung kết (chung kết kép công bằng)', một trận đấu đặt lại duy nhất được lên lịch nếu kỳ thủ ở nhánh thua thắng trận chung kết lớn đầu tiên - khi đó cả hai đều có đúng một thất bại. Một trận chung kết hòa luôn phải được quyết định bằng tay.",
          "badges": [
            "Single final",
            "Bracket reset"
          ]
        },
        {
          "title": "Quy định đấu phụ cho các trận hòa",
          "content": "Bốn chế độ: 'thủ công' (trọng tài chọn người chiến thắng), 'chỉ armageddon', 'blitz playoff → armageddon' và 'FIDE chain: quick → blitz → armageddon'. Các giai đoạn cờ nhanh và cờ chớp gồm hai ván, mỗi giai đoạn armageddon gồm một ván. Trận Armageddon không đối xứng: Trắng phải thắng, hòa được tính là Đen thắng - đó là lý do tại sao chuỗi luôn kết thúc ở đó. Các điều khiển thời gian cho nhanh, chớp nhoáng và armageddon (Trắng/Đen) được cấu hình cùng với.",
          "badges": [
            "MANUAL",
            "ARMAGEDDON",
            "BLITZ",
            "FIDE"
          ]
        },
        {
          "title": "Một vòng đấu phụ diễn ra thế nào",
          "content": "Khi bạn tạo vòng tiếp theo, hệ thống sẽ tạo một vòng tiebreak riêng biệt chỉ dành cho các trận đấu hòa - chỉ bao gồm các cặp bị ảnh hưởng và được gắn nhãn theo giai đoạn của nó (vòng playoff nhanh, trận playoff chớp nhoáng, trận armageddon). Chơi vòng đó, sau đó tạo lại vòng tiếp theo. Đối với các đội, chơi lại nhanh và cờ chớp đấu trên tất cả các bàn trong khi armageddon chỉ có bàn 1, với tỷ lệ hòa thuộc về đội khách."
        },
        {
          "title": "Phân định các trận hòa thủ công",
          "content": "Ở chế độ 'thủ công' - hoặc khi chuỗi đã hết - hệ thống báo cáo rằng ít nhất một trận đấu đã kết thúc với tỷ số hòa. Hộp thoại 'Giải quyết các trận đấu loại trực tiếp có kết quả hòa' cho phép bạn chọn người chiến thắng trong mỗi trận đấu và tạo vòng tiếp theo từ đó. Quyết định được kiểm tra và có thể được ghi đè bằng cách chọn lại."
        },
        {
          "title": "Khóa gì sau vòng 1",
          "content": "Ngay sau khi vòng 1 được xếp cặp, thể thức nhánh đấu, số trận mỗi trận và phương thức xếp hạt giống sẽ bị khóa (HTTP 409); chính sách tiebreak và các biện pháp kiểm soát thời gian của nó vẫn có thể chỉnh sửa được. Trình chỉnh sửa gieo hạt thủ công kéo và thả chỉ khả dụng cho các trận đấu loại trực tiếp riêng lẻ với phương pháp gieo hạt 'thủ công' và trước vòng đầu tiên. Bên trong một hệ thống nhiều giai đoạn, giai đoạn loại trực tiếp chọn hạt giống cho các vòng loại của nó từ quá trình chuyển đổi, vì vậy phương pháp gieo hạt của giải đấu không được áp dụng ở đó.",
          "badges": [
            "Lock",
            "409"
          ]
        },
        {
          "title": "Hiển thị và nhãn vòng",
          "content": "Trên trang ghép nối, bạn có thể chuyển đổi giữa nhánh đấu và danh sách vòng; trong loại trực tiếp kép, nhánh thắng, nhánh thua và trận chung kết được hiển thị riêng. Nhánh đấu công khai nằm ở /public/tournaments/<slug>/bracket. Nhãn vòng có nguồn gốc: chung kết, bán kết, tứ kết, nếu không thì 'vòng 16/32/…', cộng với 'kẻ thua R n', 'chung kết lớn', 'chung kết lớn (đặt lại)' và 'trận tranh hạng 3'."
        }
      ]
    },
    {
      "id": "dwz-reports",
      "title": "DWZ: danh sách, xem trước và tệp báo cáo",
      "icon": "🧾",
      "items": [
        {
          "title": "Danh sách DWZ đến từ đâu",
          "content": "Danh sách DWZ không được tải lên mà được đồng bộ hóa tự động thông qua giao diện REST của cổng xếp hạng của liên đoàn Đức. Trên /rated-lists, danh sách DWZ xuất hiện cùng với thời hạn hiệu lực, số lượng kỳ thủ và ngày nhập; các nút tải lên và đồng bộ lại ở đó chỉ áp dụng cho danh sách FIDE.",
          "badges": [
            "REST",
            "Sync-only"
          ]
        },
        {
          "title": "Đồng bộ hóa hàng ngày",
          "content": "Đồng bộ hóa DWZ chạy hàng ngày lúc 03:00 và khi máy chủ khởi động nếu danh sách hiện có cũ hơn bảy ngày. Nếu dữ liệu của cổng xếp hạng không thay đổi kể từ lần nhập cuối cùng thì quá trình nhập sẽ bị bỏ qua — danh sách có vẻ 'không được cập nhật' thường là chính xác chứ không phải bị hỏng. Việc nhập lại bắt buộc chỉ khả dụng thông qua trình kích hoạt công việc của quản trị viên. Mỗi lần chạy đều tạo ra một mục nhập công việc; Quá trình nhập DWZ và FIDE khóa lẫn nhau để máy chủ không bao giờ thực hiện hai lần nhập lớn cùng một lúc.",
          "badges": [
            "Daily 03:00",
            "Skip-if-unchanged"
          ]
        },
        {
          "title": "Xem trước DWZ bên trong một giải đấu",
          "content": "Cột 'Xem trước DWZ' ước tính DWZ mới sau mỗi vòng đấu theo quy định xếp hạng của Đức (hệ số phát triển với khả năng tăng tốc của thanh niên dưới 20 và phanh dưới DWZ 1300 theo điểm âm). Các ván xử thua và miễn đấu đều bị bỏ qua. Kỳ thủ chưa được xếp hạng chỉ nhận được DWZ đầu tiên sau ít nhất năm trận đấu với các đối thủ được xếp hạng. Cơ sở là xếp hạng bị đóng băng khi bắt đầu giải đấu. Bản xem trước rõ ràng là không chính thức - chỉ kết quả tính của liên đoàn mới có giá trị.",
          "badges": [
            "Unofficial",
            "First DWZ after 5 games"
          ]
        },
        {
          "title": "Chỉ số DWZ có ý nghĩa",
          "content": "DWZ được hiển thị dưới dạng 'xếp hạng - chỉ số' (ví dụ: 1900 - 65). Chỉ số giới hạn khoảng cách mà xếp hạng có thể di chuyển và tự động xuất phát từ danh sách DWZ. Đối với kỳ thủ nhập bằng tay không có chỉ mục, bản xem trước sử dụng giới hạn dành cho kỳ thủ đã thành lập thay vì giới hạn rất chặt chẽ cho người mới bắt đầu. DWZ bằng 0 có nghĩa là 'không có xếp hạng quốc gia' - các thành viên liên đoàn không có DWZ xuất hiện theo cách đó trong danh sách."
        },
        {
          "title": "Tạo tệp báo cáo DWZ",
          "content": "'Xuất DWZ' trên tổng quan giải đấu tạo ra tệp XML cho cổng xếp hạng (lược đồ DSB_DWZ_TournamentReport 2.5), cho mọi loại giải đấu. Chỉ bao gồm các vòng đã hoàn thành; Các vòng đấu loại trực tiếp (nhanh, chớp nhoáng, armageddon) bị loại trừ, trong khi bao gồm cả vòng loại trực tiếp. Các sự kiện đồng đội được trình bày theo từng bàn dưới dạng các ván cá nhân. Mã nhận dạng giải đấu luôn ổn định trong các lần xuất lặp lại để có thể khớp các chỉnh sửa.",
          "badges": [
            "Schema 2.5",
            "Rating portal"
          ]
        },
        {
          "title": "Việc xuất cần những gì",
          "content": "Nếu thiếu dữ liệu bắt buộc, quá trình xuất sẽ bị hủy bỏ với danh sách lỗi cụ thể thay vì tạo ra một tệp không sử dụng được: địa điểm, kiểm soát thời gian, ngày bắt đầu, số vòng đấu hợp lệ, ít nhất hai người tham gia, ít nhất một ván được tính hệ số, cùng với năm sinh và thứ hạng ban đầu duy nhất cho mỗi kỳ thủ. Thông báo nêu tên những kỳ thủ liên quan - điền dữ liệu và xuất lại.",
          "badges": [
            "Pre-flight check"
          ]
        },
        {
          "title": "Tìm kỳ thủ liên đoàn công khai",
          "content": "Tìm kiếm danh sách DWZ cũng hoạt động mà không cần đăng nhập (tự đăng ký, tìm kiếm kỳ thủ): ít nhất hai ký tự, giới hạn 30 yêu cầu mỗi IP mỗi phút. Một kỳ thủ liên đoàn có một bản ghi cho mỗi câu lạc bộ - bản ghi đang hoạt động có thẩm quyền và xác định câu lạc bộ được hiển thị."
        }
      ]
    },
    {
      "id": "wizard-and-expert",
      "title": "Trình hướng dẫn và chế độ chuyên gia",
      "icon": "🧭",
      "items": [
        {
          "title": "Trình hướng dẫn từng bước",
          "content": "Các giải đấu mới được tạo tại /tournaments/new theo năm bước: thể loại, thông tin cơ bản, định dạng vòng đấu &, tính điểm xếp hạng &, xem lại và tạo &. Việc chọn thẻ 'Nhiều giai đoạn' ở bước loại sẽ thêm bước quy trình giai đoạn. Bước xem lại hiển thị chính xác những gì sẽ được lưu.",
          "badges": [
            "5 steps"
          ]
        },
        {
          "title": "Gợi ý số vòng",
          "content": "Nhập số lượng kỳ thủ dự kiến và trình hướng dẫn gợi ý số vòng chơi (ví dụ: 5 vòng tối đa 8 kỳ thủ, 7 vòng tối đa 32, 9 vòng tối đa 64). Con số này mang tính chất tư vấn và không được lưu trữ. Đối với các giải đấu vòng tròn và loại trực tiếp, số vòng đấu vẫn được lấy từ danh sách kỳ thủ."
        },
        {
          "title": "Chế độ chuyên gia",
          "content": "'Chuyển sang chế độ chuyên gia' mở /giải đấu/mới/chuyên gia với hình thức giống như cài đặt giải đấu — mọi tab trên một màn hình mà không có hướng dẫn từng bước. Nó lưu theo cùng một đường dẫn nên kết quả giống hệt nhau.",
          "badges": [
            "All tabs"
          ]
        }
      ]
    },
    {
      "id": "live-broadcast",
      "title": "Phát sóng trực tiếp ván đấu",
      "icon": "🎥",
      "items": [
        {
          "title": "Ba loại nguồn",
          "content": "Tab 'Phát sóng' là nơi bạn thiết lập nguồn trực tiếp: 'URL PGN' (tệp PGN được cập nhật liên tục do DGT LiveChess, LiveChess Cloud hoặc chương trình phát sóng Lichess xuất bản), 'Tải lên PGN' (tệp có dung lượng tối đa 2 MB; tải lên lại sẽ thay thế các ván đã tải trước đó) hoặc 'DGT LiveChess' (kết nối trực tiếp đến máy chủ LiveChess trên mạng địa điểm, bằng nút 'kết nối thử nghiệm'). Khoảng thời gian bỏ phiếu có thể được cấu hình.",
          "badges": [
            "PGN URL",
            "PGN upload",
            "DGT"
          ]
        },
        {
          "title": "Relay cho bản cài đặt trên đám mây",
          "content": "Nếu OpenPairing chạy trên đám mây thì nó không thể truy cập mạng địa điểm. Trong trường hợp đó, hãy chạy tập lệnh chuyển tiếp đi kèm (scripts/broadcast-relay.ts) trên máy tính xách tay của giải đấu với địa chỉ LiveChess, URL nhập và mã thông báo hiển thị khi nguồn được tạo; nó đẩy các ván đấu ra ngoài.",
          "badges": [
            "Relay",
            "Token"
          ]
        },
        {
          "title": "Ghép ván đấu với cặp đấu",
          "content": "Các ván đấu được ghép với các cặp đấu theo thứ tự sau: ánh xạ thủ công, sau đó là số bàn từ PGN (với độ lệch số bàn có thể định cấu hình) và cuối cùng là khớp tên. Nếu nó vẫn mơ hồ thì ván đấu sẽ bị đánh dấu là chưa ghép và không bao giờ đoán được — bạn tự gán nó trong hộp thoại.",
          "badges": [
            "Offset",
            "Manual"
          ]
        },
        {
          "title": "Kết quả từ phát sóng",
          "content": "Tùy chọn chương trình phát sóng có thể gợi ý kết quả. Các đề xuất sẽ xuất hiện trong cùng hàng đợi với nội dung gửi của kỳ thủ và không bao giờ được áp dụng tự động - việc phê duyệt vẫn thuộc về bạn.",
          "badges": [
            "Opt-in"
          ]
        },
        {
          "title": "Trang ván đấu công khai",
          "content": "Khán giả theo dõi các ván đấu tại /public/tournaments/<slug>/games: sơ đồ, đồng hồ, kết quả và trình xem ván đấu để xem từng nước đi; các ván đang diễn ra sắp xếp đầu tiên và trang sẽ tự làm mới. Có thể tải xuống PGN của một vòng đấu hoặc của toàn bộ giải đấu. Các ván Chess960 được phân tích cú pháp chính xác.",
          "badges": [
            "PGN download"
          ]
        }
      ]
    },
    {
      "id": "media-and-description",
      "title": "Hình ảnh, ảnh chụp và văn bản giải đấu",
      "icon": "🖼️",
      "items": [
        {
          "title": "Ảnh bìa và thư viện ảnh",
          "content": "Tab 'Phương tiện' là nơi bạn tải lên biểu ngữ ở đầu trang giải đấu công cộng và tối đa 20 ảnh trong thư viện (mỗi ảnh 5 MB, JPEG/PNG/WebP; chúng được thay đổi kích thước phía máy chủ và được lưu trữ dưới dạng WebP). Sắp xếp lại chúng bằng cách kéo; chú thích là tùy chọn.",
          "badges": [
            "max. 20 photos",
            "5 MB"
          ]
        },
        {
          "title": "Duyệt ảnh kỳ thủ",
          "content": "Kỳ thủ có thể đóng góp hình ảnh của mình thông qua cổng thông tin. Chúng chỉ xuất hiện sau khi bạn phê duyệt trong phần 'đang chờ phê duyệt'; chỉ những hình ảnh thư viện được phê duyệt mới được công khai. Chú thích bị loại bỏ phía máy chủ HTML.",
          "badges": [
            "Moderation"
          ]
        },
        {
          "title": "Mô tả giải đấu",
          "content": "Tab 'Mô tả' chứa trình soạn thảo văn bản đa dạng thức (tiêu đề, danh sách, trích dẫn, liên kết, bảng) cho văn bản giải đấu dạng tự do được hiển thị trên trang công khai. Văn bản có thể được duy trì bằng cả tiếng Đức và tiếng Anh."
        },
        {
          "title": "Nhập thông báo hiện có",
          "content": "Thay vì nhập lại, hãy tải thông báo hiện có lên dưới dạng.docx,.odt,.pdf hoặc.rtf (tối đa 10 MB). Văn bản được chuyển đổi và vẫn có thể chỉnh sửa được trong trình chỉnh sửa; hình ảnh không được chuyển sang. Kiểm tra nó trước khi lưu - nội dung nhập sẽ thay thế văn bản hiện tại.",
          "badges": [
            "docx",
            "odt",
            "pdf",
            "rtf"
          ]
        }
      ]
    },
    {
      "id": "activity-and-disputes",
      "title": "Nhật ký hoạt động và khiếu nại kết quả",
      "icon": "📜",
      "items": [
        {
          "title": "Lịch sử giải đấu",
          "content": "Tab 'Hoạt động' ghi lại mọi thay đổi đối với giải đấu — từ việc tạo cặp đấu cho đến chỉnh sửa kết quả cho đến kết thúc một giai đoạn. Lọc theo mức độ nghiêm trọng (thông tin, thông báo, quan trọng), tác nhân (trọng tài, hệ thống, kỳ thủ trong cổng), thực thể và phạm vi thời gian; mỗi mục mở rộng thành so sánh trước/sau. Chủ sở hữu có thể xuất nhật ký dưới dạng CSV.",
          "badges": [
            "Filters",
            "Diff",
            "CSV"
          ]
        },
        {
          "title": "Lịch sử công khai",
          "content": "Một tập hợp con của các sự kiện cũng xuất hiện tại /public/tournaments/<slug>/activity. Các trường cá nhân (email, số điện thoại, ngày sinh, địa chỉ, số thành viên và số FIDE) bị xóa và các sự kiện nội bộ hoàn toàn được giữ kín.",
          "badges": [
            "Redacted"
          ]
        },
        {
          "title": "Khiếu nại kết quả",
          "content": "Khi kỳ thủ phản đối một kết quả đã được xác nhận, tranh chấp sẽ được tạo ra. /tournaments/<id>/disputes liệt kê mọi trường hợp có vòng, kỳ thủ, kết quả được xác nhận, lý do và trạng thái (đang chờ xử lý, đã giải quyết, bị từ chối). Trang hiện không được liên kết từ dải tab và được mở qua địa chỉ của nó. Việc giải quyết tranh chấp có thể dẫn đến kết quả được sửa chữa - kết quả đó được ghi vào cặp đấu, kết quả bàn và điểm vòng, đồng thời được kiểm tra.",
          "badges": [
            "pending",
            "resolved",
            "rejected"
          ]
        }
      ]
    },
    {
      "id": "backups-and-restore",
      "title": "Sao lưu, khôi phục và nhập",
      "icon": "💾",
      "items": [
        {
          "title": "Điểm khôi phục tự động",
          "content": "Trước khi thực hiện các hoạt động rủi ro, hệ thống sẽ tự sao lưu. Trình kích hoạt được liệt kê cùng với: tạo ghép nối, tạo lại ghép nối, chỉnh sửa ghép nối, ghi đè kết quả, xóa vòng, nhập kỳ thủ hàng loạt, chuyển đổi loại, trước khi khôi phục — cộng với 'thủ công' cho các điểm bạn tự tạo.",
          "badges": [
            "Auto",
            "Manual"
          ]
        },
        {
          "title": "Khôi phục và tải xuống",
          "content": "Trong tab 'Sao lưu', mọi điểm đều có thể được tải xuống, xóa hoặc khôi phục. Việc khôi phục sẽ thay thế tất cả dữ liệu giải đấu hiện tại bằng dữ liệu của bản sao lưu — hộp thoại cho biết rằng thao tác này không thể hoàn tác và điểm 'trước khi khôi phục' sẽ tự động được thực hiện trước tiên."
        },
        {
          "title": "Tạo giải đấu từ tệp sao lưu",
          "content": "Danh sách giải đấu cung cấp 'Nhập bản sao lưu': tệp sao lưu JSON trở thành một giải đấu mới — hữu ích để tiếp quản một giải đấu từ một bản cài đặt khác hoặc làm cho sự kiện đã lưu trữ có thể đọc lại được.",
          "badges": [
            "JSON"
          ]
        },
        {
          "title": "Nhập từ URL TRF",
          "content": "'Nhập từ URL' tìm nạp tệp FIDE TRF trực tiếp từ một địa chỉ công cộng (ví dụ: xuất TRF của Lichess Swiss hoặc liên kết do SwissChess, JaVaFo hoặc bbpPairings tạo ra) và tạo một giải đấu mới với kỳ thủ, vòng đấu và kết quả. Chỉ các tệp TRF mới được chấp nhận; địa chỉ nội bộ bị chặn và kích thước cũng như thời lượng bị giới hạn.",
          "badges": [
            "TRF",
            "URL"
          ]
        }
      ]
    },
    {
      "id": "chess960",
      "title": "Chess960 (Fischer Random)",
      "icon": "♟️",
      "items": [
        {
          "title": "Bật và chọn chế độ",
          "content": "Công tắc 'Cờ vua960 (Fischer Random)' khiến mọi ván đấu đều bắt đầu từ thế hòa; cặp đấu, màu quân và việc tính hệ số không thay đổi. Chế độ vị trí quyết định tần suất một vị trí mới được rút ra: một vị trí cho toàn bộ giải đấu, một vị trí cho mỗi vòng (lựa chọn thông thường) hoặc một thế cờ cho mỗi ván/bàn.",
          "badges": [
            "Tournament",
            "Round",
            "Game"
          ]
        },
        {
          "title": "Số thế cờ",
          "content": "Các vị trí được xác định bằng số Scharnagl từ 0 đến 959; số 518 là vị trí bắt đầu cổ điển. Đối với chế độ 'một vị trí cho toàn bộ giải đấu', bạn có thể ghim một số cố định; để trống trường rút thăm ngẫu nhiên khi vòng 1 được tạo."
        },
        {
          "title": "Thay đổi và bốc thăm lại",
          "content": "'Thay đổi vị trí' cho phép bạn đặt một số khác cho một vòng hoặc một ván đấu, nhập FEN Cờ vua960 hợp lệ, vẽ lại hoặc vẽ lại mỗi ván trong một vòng; FEN có thể được sao chép để bày bàn cờ và màn hình. Công tắc Chess960 tự khóa sau khi vòng 1 được ghép nối - vị trí mỗi vòng vẫn có thể thay đổi.",
          "badges": [
            "FEN",
            "Redraw"
          ]
        }
      ]
    },
    {
      "id": "arbiter-tools",
      "title": "Thêm công cụ cho ngày giải đấu",
      "icon": "🧰",
      "items": [
        {
          "title": "Xem giải đấu của trọng tài khác",
          "content": "Với tư cách là trọng tài, bạn có thể đọc mọi giải đấu trên nền tảng — tổng quan, kỳ thủ, đội, cặp đấu, bảng xếp hạng, báo cáo và cài đặt dưới dạng bề mặt chỉ xem, cùng với xuất dữ liệu TRF, DWZ và Excel. Các khu vực có dữ liệu cá nhân hoặc nhạy cảm được ẩn: nhật ký hoạt động, danh sách cộng tác viên, bản sao lưu, đăng ký, đăng ký, phương tiện và tranh chấp. Bạn không thể thay đổi bất cứ điều gì - điều đó đòi hỏi quyền sở hữu hoặc sự hợp tác.",
          "badges": [
            "Read-only"
          ]
        },
        {
          "title": "Bảng điểm danh và QR",
          "content": "Khi tính năng đăng ký được bật, bảng điều khiển sẽ tính số kỳ thủ đã đăng ký, đang chờ xử lý và tổng số kỳ thủ, đồng thời hiển thị phương pháp cho mỗi mục nhập. 'Quét mã QR' kiểm tra kỳ thủ thông qua camera (mã được ký và xác minh phía máy chủ). 'Đánh dấu những người vắng mặt không hoạt động' gắn cờ mọi kỳ thủ chưa đăng ký là không hoạt động trong một lần, vì vậy họ không được ghép nối.",
          "badges": [
            "QR",
            "Absentees"
          ]
        },
        {
          "title": "Danh sách kiểm tra trước khi xếp cặp",
          "content": "Trên trang ghép nối, 'Danh sách kiểm tra' mở ra cái nhìn tổng quan về mỗi kỳ thủ với điểm số, lịch sử màu sắc trong tất cả các vòng đấu, đối thủ trước đó bao gồm cả điểm số của họ và trạng thái nổi (nổi lên hoặc xuống). Đây là bước kiểm tra cổ điển trước khi công bố cặp đấu.",
          "badges": [
            "Colours",
            "Floats"
          ]
        },
        {
          "title": "Tự động điền lịch thi đấu",
          "content": "Trong tab 'Lịch biểu', 'Tự động điền' lấy mỗi ngày tròn từ ngày bắt đầu, thời gian bắt đầu và khoảng thời gian (hàng ngày, 2 ngày một lần, hàng tuần hoặc số giờ miễn phí). Ngày riêng lẻ có thể được ghi đè sau đó; 'Xóa' đặt lại mọi thứ."
        },
        {
          "title": "Chuyển kỳ thủ sang giải đấu cùng sự kiện",
          "content": "Nếu ai đó đăng ký sai phần, 'Chuyển' sẽ chuyển họ sang giải đấu khác của cùng sự kiện. Điều đó chỉ có tác dụng khi cả hai giải đấu đều chưa bắt đầu một vòng đấu; thứ hạng bắt đầu, phân bàn và hệ số khi bắt đầu đã cố định được tính toán lại ở đích và nước đi được kiểm tra.",
          "badges": [
            "before round 1",
            "same event"
          ]
        }
      ]
    },
    {
      "id": "pre-round-one-and-ux",
      "title": "Kiểm tra trước vòng 1 và công cụ hỗ trợ UX",
      "icon": "⚠️",
      "items": [
        {
          "title": "Cảnh báo sắp xếp trước vòng 1",
          "content": "Trước khi kết hợp vòng 1, hệ thống kiểm tra xem những người tham gia có được sắp xếp theo hệ số (và, với các đội, thứ tự bàn là đúng). Nếu không, một cảnh báo liệt kê các kỳ thủ hoặc bàn bị ảnh hưởng - và một bánh mì nướng nghe cũng cháy, do đó, các ám hiệu không mất nếu hộp thoại bị mất. Bạn vẫn có thể xếp cặp hoặc sửa lỗi này trước.",
          "badges": [
            "Pre-R1",
            "Toast"
          ]
        },
        {
          "title": "Trợ giúp ngay trong phần cài đặt",
          "content": "Những màn hình cho sự bùng nổ thắt, phân loại và giải thưởng mang những lời giải thích ngắn gọn về mỗi kỳ học. Các tùy chọn ít sử dụng không còn cần thiết phải bật ngược trở lại hướng dẫn.",
          "badges": [
            "Tooltips"
          ]
        },
        {
          "title": "Hệ số phụ với hai chữ số thập phân",
          "content": "Các giá trị của sự bẻ gãy liên kết được dịch một cách nhất quán với hai số thập phân (v. d., 12.50 thay vì 12.5). Điều này tránh nhầm lẫn với điểm và khớp với kết xuất của báo cáo DSB."
        },
        {
          "title": "Đăng ký chỉ theo lời mời",
          "content": "Trong giải đấu sắp đặt bạn có thể đánh dấu sự kiện là chỉ khách mời. Hệ thống này tạo ra một biểu tượng đăng ký bí mật; chỉ có thể truy cập trang đăng ký bằng địa chỉ Mạng có hiệu lực. Giải đấu vẫn được công khai nhìn thấy nhưng tham gia được kiểm soát.",
          "badges": [
            "Invite-Only"
          ]
        }
      ]
    }
  ],
  "adminSection": [
    {
      "id": "admin-overview",
      "title": "Tổng quan bảng quản trị",
      "icon": "🛡️",
      "items": [
        {
          "title": "Truy cập qua /admin",
          "content": "Người dùng có vai trò ADMIN hay SUP ADMIN nhận được một mục dành riêng dưới /admin với ba thẻ: Jobs, hệ thống và người dùng. ARBITER, PLAYER, và các vai trò của người xem không thể vào và chuyển hướng sang / trang trí (hoặc / / / tôi cho PLAYER).",
          "badges": [
            "ADMIN",
            "SUPER_ADMIN"
          ]
        },
        {
          "title": "Vai trò và quyền hạn",
          "content": "Năm vai trò, thấp nhất để truy cập cao nhất: lookER (phục vụ cho một vai trò chỉ đọc trong tương lai; không thể được chỉ định trong bản phát hành này). PLAYER (dữ liệu kỳ thủ chủ + đọc; có thể giữ hàng đa liên kết với nhau thay mặt trẻ em hoặc tập sự). ARBITER (trước kia là giải đấu + hợp tác). ADMIN (tất cả các giải đấu/thời gian/thời gian, quản lý người dùng cho các vai trò không phải là tối ưu). SUPS ADMIN (tất cả mọi thứ trên, cộng với việc khuyến khích những người khác vào bộ điều khiển, truy cập vào /api/admin/ System, và những công việc phá hủy như dự phòng). Chỉ có một SORDMIN có sẵn mới có thể cung cấp ADMIN hoặc SUPADMIN.",
          "badges": [
            "VIEWER",
            "PLAYER",
            "ARBITER",
            "ADMIN",
            "SUPER_ADMIN"
          ]
        }
      ]
    },
    {
      "id": "admin-impersonation",
      "title": "Đăng nhập thay người dùng",
      "icon": "🎭",
      "items": [
        {
          "title": "Đăng nhập với tư cách người dùng khác",
          "content": "Từ thẻ người dùng, ADMIN có thể giả dạng người dùng khác — hữu ích để hỗ trợ và tái tạo các vấn đề đã báo cáo. Quản trị ban đầu liên kết với nhau ở phía sau.",
          "badges": [
            "Support"
          ]
        },
        {
          "title": "Biểu ngữ và an toàn",
          "content": "Trong khi việc mạo danh được bật, mỗi trang hiển thị một băng cờ với tên người dùng giả và tên của admin gốc. Băng cờ nằm trong luồng tài liệu thông thường (không dính), vì vậy nó không chồng lên nhau với navbar."
        },
        {
          "title": "Kết thúc đăng nhập thay",
          "content": "PST / api/auth/end-manion kết thúc phiên chạy và phục hồi tài khoản gốc. Những người gọi ẩn danh nhận được 40%, những người gọi xác thực mà không cần phải mạo danh có 400 — mã số rõ ràng để theo dõi.",
          "badges": [
            "401 vs 400"
          ]
        }
      ]
    },
    {
      "id": "admin-users",
      "title": "Quản lý người dùng",
      "icon": "👤",
      "items": [
        {
          "title": "Liệt kê và tạo người dùng",
          "content": "Thẻ người dùng liệt kê mọi tài khoản có email, vai trò và ngày tạo. Yêu cầu mật khẩu mới được hiển thị một lần."
        },
        {
          "title": "Thay đổi vai trò",
          "content": "Nhấn chuột thay đổi vai trò của người dùng. Hệ thống khởi động được bảo vệ khỏi sự suy thoái tình cờ — không thể hạ thấp xuống ARBITER hoặc PLAYER.",
          "badges": [
            "Bootstrap protection"
          ]
        },
        {
          "title": "Đặt lại mật khẩu",
          "content": "« Đặt lại mật khẩu » tạo một mật khẩu tạm thời mới cho người dùng. Người dùng được nhắc thay đổi nó khi đăng nhập lần tới."
        },
        {
          "title": "Xoá người dùng",
          "content": "Loại bỏ một người dùng vượt qua các giải đấu của họ trên mỗi giản đồ; nó nên được cố ý."
        }
      ]
    },
    {
      "id": "admin-jobs",
      "title": "Tác vụ và kích hoạt thủ công",
      "icon": "⚙️",
      "items": [
        {
          "title": "Chạy tác vụ",
          "content": "Từ thẻ Jobs, bạn có thể tự động gây ra ba tác vụ nền: đồng bộ DWZ (nhập danh sách hệ số), DB sao lưu (ổ tay ghi lưu) và thanh tẩy sao lưu ( phù hợp với chính sách hiệu chỉnh). Mọi khởi đầu đều ghi lại một hàng JobRun.",
          "badges": [
            "DWZ",
            "DB Backup",
            "Purge"
          ]
        },
        {
          "title": "Đầu ra trực tiếp (SSE)",
          "content": "Trong khi một công việc chạy luồng đầu ra cho trình duyệt qua các sự kiện của máy phục vụ. Bạn thấy tiến trình, lỗi và trạng thái cuối cùng mà không cần tải lại."
        },
        {
          "title": "Lịch sử tác vụ",
          "content": "Việc chạy bộ vẫn tiếp tục với nhãn thời gian đầu/ cuối, thời gian, trạng thái thoát và đầu ra. Sử dụng lịch sử để xác minh, e.g., thiết bị dự phòng tối qua thực sự đã thành công."
        },
        {
          "title": "Buộc đồng bộ lại DWZ",
          "content": "Vụ nổ bom DWZ bằng tay đã bỏ qua những vụ cố chấp và tái khởi động lại danh sách DSB. Có ích khi dữ liệu cũ còn tồn tại sau khi thay đổi danh sách.",
          "badges": [
            "Force resync"
          ]
        }
      ]
    },
    {
      "id": "admin-system",
      "title": "Trạng thái hệ thống",
      "icon": "📈",
      "items": [
        {
          "title": "Cơ sở dữ liệu và migration",
          "content": "Thẻ hệ thống thăm dò kết nối DB và chỉ ra cuộc di cư mới nhất của Prisma. Rất hữu ích để xác nhận rằng tất cả các tàu vận hành/container đều ở cùng một chỗ."
        },
        {
          "title": "Trạng thái Cron",
          "content": "Đối với mỗi cron có sẵn (đồng bộ DWZ, dự phòng, thanh lọc dự phòng, tổng kết lại mỗi ngày) nhãn thời gian của lần chạy thành công cuối cùng được hiển thị. Một mục còn thiếu có nghĩa là công việc không chạy hoặc bị tắt."
        },
        {
          "title": "Biến môi trường",
          "content": "Các biến số quan trọng (DATABASE URL, NEXTAUTH URL, SBL *, ADMIN NOTICAMANS Nhóm Việt hoá v. v. v.) được liệt kê với trạng thái hiện diện của họ — giá trị KHÔNG được hiển thị, chỉ « set » thôi. Cho phép bạn tìm ra khoảng trống cấu hình mà không để lộ bí mật.",
          "badges": [
            "Masked"
          ]
        },
        {
          "title": "Thông tin thời gian chạy",
          "content": "Phiên bản nút, thời gian máy chủ, và cái nắp ngăn chứa (1536 MB). Cái nắp có chủ đích: nó xuất hiện những tình huống ngoài ký ức trước khi hạt nhân giết chết quá trình."
        }
      ]
    },
    {
      "id": "admin-notifications",
      "title": "Thông báo lỗi",
      "icon": "📧",
      "items": [
        {
          "title": "Người nhận",
          "content": "Bất cứ ai được cấu hình trong ADMIN NOTIRIAQL Nhóm Việt hoá KDE sẽ nhận được email chỉ trích. Nếu không có chuông báo động, hãy âm thầm cảnh giác."
        },
        {
          "title": "Điều gì kích hoạt cảnh báo",
          "content": "Cảnh báo cháy: HTTP 5xx, theo dõi mã 4x3/409/43), không thành công trong việc nhập khẩu (danh sách này, TRF), không thể sao lưu, ngoại lệ không được kiểm tra, và hủy bỏ OOOOOOMT.",
          "badges": [
            "5xx",
            "Import",
            "Backup",
            "OOM"
          ]
        },
        {
          "title": "Chống trùng lặp",
          "content": "Lỗi giống nhau được than đá trên cửa sổ trượt (tay và loại) do đó một cơn bão 5xx không tạo ra hàng trăm email. Chiều dài cửa sổ có thể cấu hình qua ADMIN NEN NORIFAP DEPETES."
        },
        {
          "title": "Trình theo dõi OOM (sidecar)",
          "content": "Một công-ten-nơ riêng biệt quan sát các bản ghi của ứng dụng container cho các mẫu OOOOOOOOM/abort và email các admin thậm chí nếu quá trình ứng dụng không còn hoạt động. Anh được thông báo qua các vụ tai nạn.",
          "badges": [
            "Docker",
            "Sidecar"
          ]
        },
        {
          "title": "Tóm tắt mỗi ngày",
          "content": "Theo phương diện khác, một cron gửi đến một sự tiêu hóa hàng ngày của mỗi báo động từ 24 giờ cuối cùng — kể cả những người bị ức chế bởi sự suy giảm trí nhớ. Có ích cho việc phát hiện những thứ bay dưới radar.",
          "badges": [
            "Daily summary"
          ]
        }
      ]
    },
    {
      "id": "admin-directories",
      "title": "Danh mục, bảng xếp hạng và nhật ký kiểm tra",
      "icon": "🗂️",
      "items": [
        {
          "title": "Các tab quản trị khác",
          "content": "Ngoài Công việc, Hệ thống và Người dùng còn có tab 'Câu lạc bộ' và — chỉ dành cho SUPER_ADMIN — 'Nhật ký kiểm tra'. Nhật ký kiểm tra liệt kê các sự kiện của người dùng (đã tạo, cập nhật, thay đổi vai trò, xóa, mạo danh, đặt lại mật khẩu) và các thay đổi đối với cài đặt hệ thống với dấu thời gian, tác nhân và tài khoản bị ảnh hưởng, 50 mục mỗi trang.",
          "badges": [
            "Clubs",
            "Audit log"
          ]
        },
        {
          "title": "Dựng lại danh mục câu lạc bộ và bảng xếp hạng",
          "content": "Thư mục công khai câu lạc bộ và bảng xếp hạng kỳ thủ được lấy từ danh sách xếp hạng và được xây dựng lại sau mỗi lần nhập DWZ hoặc FIDE thành công (loại công việc 'xây dựng lại thư mục câu lạc bộ' và 'xây dựng lại thứ hạng'). Việc xây dựng lại không thành công khiến quá trình nhập trở nên hợp lệ; quá trình xây dựng lại cũng có thể được kích hoạt bằng tay và mọi thứ còn thiếu sẽ được xử lý khi khởi động máy chủ.",
          "badges": [
            "After import",
            "Manual"
          ]
        },
        {
          "title": "Tọa độ câu lạc bộ",
          "content": "Tab 'Câu lạc bộ' là nơi duy trì tọa độ của bản đồ câu lạc bộ; một thư mục địa điểm được nhóm sẽ tự động điền vào các vị trí bị thiếu. Các câu lạc bộ không còn xuất hiện trong bất kỳ danh sách nào sẽ được đánh số 0 thay vì bị xóa, do đó tọa độ đã nhập một lần sẽ được giữ nguyên.",
          "badges": [
            "Map"
          ]
        }
      ]
    },
    {
      "id": "admin-rating-lists",
      "title": "Nhập danh sách hệ số (idempotent)",
      "icon": "🔁",
      "items": [
        {
          "title": "Tiếp tục sau khi thất bại một phần",
          "content": "Nếu việc nhập danh sách hệ số bị dừng phần mở rộng qua (v. d. trục trặc mạng), thì chạy tiếp tục từ chỗ nó còn lại thay vì bắt đầu lại. Được thực hiện qua những chỉ số đặc biệt một phần (pkz for DWZ, fideId for FUD) và bỏ quaDuplicates."
        },
        {
          "title": "Hoán đổi nguyên tử",
          "content": "Nạp lại danh sách không phải là trước tiên xóa sạch bảng cũ — tìm kiếm vẫn còn sẵn sàng trong suốt nhập. Chỉ khi kết thúc hệ thống mới đổi thành danh sách mới, nên không có cửa sổ tìm kiếm rỗng.",
          "badges": [
            "No-downtime"
          ]
        },
        {
          "title": "Ẩn dữ liệu chưa đầy đủ",
          "content": "Việc nhập khẩu chưa hoàn tất chưa được phơi bày trong việc tìm kiếm công chúng. Kỳ thủ không bao giờ thấy một danh sách nửa tải."
        }
      ]
    }
  ],
  "developerSection": [
    {
      "id": "mcp",
      "title": "Trợ lý AI (MCP)",
      "icon": "🔌",
      "items": [
        {
          "title": "Máy chủ MCP cung cấp những gì",
          "content": "OpenPairing chạy một máy chủ Model Context Protocol tại /api/mcp (Streamable HTTP), nhờ đó các trợ lý AI như Claude có thể tra cứu dữ liệu cờ vua trực tiếp. Bạn không cần tài khoản để dùng các công cụ công khai: các giải đấu đã công bố với bảng xếp hạng, cặp đấu, bảng chéo, sơ đồ loại trực tiếp, lịch thi đấu và ván cờ PGN, tra cứu kỳ thủ DWZ/FIDE và lịch sử hệ số, câu lạc bộ, danh sách xếp hạng và kho lưu trữ DWZ cũ.",
          "badges": ["MCP", "Streamable HTTP"],
          "code": MCP_SNIPPETS.endpoint
        },
        {
          "title": "Tệp cấu hình cho máy khách HTTP",
          "content": "Các máy khách chấp nhận máy chủ MCP từ xa trong cấu hình JSON mcpServers (ví dụ Cursor) chỉ cần mục này, không cần tài khoản. Trong Claude Desktop hoặc trên claude.ai, thay vào đó hãy thêm địa chỉ ở trên làm trình kết nối tùy chỉnh (Settings → Connectors).",
          "badges": ["JSON"],
          "code": MCP_SNIPPETS.httpConfig
        },
        {
          "title": "Claude Code (dòng lệnh)",
          "content": "Chạy lệnh này trong dự án của bạn để đăng ký máy chủ trong Claude Code; thêm --scope user để dùng được trong mọi dự án. Bên trong Claude Code, /mcp cho biết kết nối có hoạt động hay không.",
          "badges": ["Claude Code"],
          "code": MCP_SNIPPETS.claudeCode
        },
        {
          "title": "Máy khách chỉ hỗ trợ stdio",
          "content": "Các máy khách chỉ có thể khởi chạy chương trình cục bộ (stdio), chẳng hạn claude_desktop_config.json trong Claude Desktop, kết nối qua cầu nối mcp-remote. Cầu nối này cần Node.js; npx sẽ tải nó về trong lần khởi động đầu tiên.",
          "badges": ["stdio", "mcp-remote"],
          "code": MCP_SNIPPETS.stdioConfig
        },
        {
          "title": "Trọng tài và quản trị viên: token API cá nhân",
          "content": "Với token API cá nhân, được gửi dưới dạng header Authorization, trọng tài và quản trị viên có toàn bộ danh mục: thiết lập giải đấu, kỳ thủ, vòng đấu, kết quả, xuất dữ liệu và quản trị. Token có thể làm những gì vai trò của bạn cho phép, chỉ đọc hoặc đọc-ghi; các thao tác không thể hoàn tác như xóa hoặc đặt lại còn cần thêm cờ riêng 'Allow destructive actions' (cho phép thao tác phá hủy). Thêm ?profile=lean (90 công cụ), core (154, mặc định) hoặc full (187) vào URL để chọn bộ công cụ.",
          "badges": ["Bearer"],
          "code": MCP_SNIPPETS.httpConfigToken,
          "href": { "label": "Tạo token API", "url": API_TOKENS_URL }
        },
        {
          "title": "Token trong Claude Code và máy khách stdio",
          "content": "Trong Claude Code, truyền token bằng --header như minh họa. Với mcp-remote, thêm \"--header\", \"Authorization:${OPENPAIRING_AUTH}\" vào args và đặt OPENPAIRING_AUTH thành \"Bearer opk_…\" trong env, giúp token không xuất hiện trong danh sách tiến trình.",
          "badges": ["Claude Code", "mcp-remote"],
          "code": MCP_SNIPPETS.claudeCodeToken
        }
      ]
    },
    {
      "id": "dev-project-layout",
      "title": "Cấu trúc dự án và quy ước",
      "icon": "📁",
      "items": [
        {
          "title": "Thư mục",
          "content": "src/app/ ( Kế tiếp.js App Rover), sc/lib/ ( lô- gic/ thương mại), sc/compents/ (UI), prisma/ (schema, di trú, hạt giống), e2e/ ( Playwright test + fixtures), bin/ (các nhị phân). Bí danh đường dẫn tới '@ /' chỉ tới 'c/'."
        },
        {
          "title": "Đọc CLAUDE.md và AGENTS.md",
          "content": "Cả hai hồ sơ ở phòng kế toán bao gồm các quy tắc. Họ đánh dấu rằng kế tiếp.js 16 đã phá vỡ các thay đổi — tham khảo hạch modules/next/dist/docs/ trước khi viết mã khuôn khổ mới."
        },
        {
          "title": "Công nghệ sử dụng",
          "content": "Tiếp theo.js 16 (App Rover, Server Citys), TypeScem, Prisma 7 + Postgrem 16, NextAuth v5 (JWT + Credentials, bcryptjs, bcryptjs), Zod v4, Vind Hook Form, Tirdwind v4, shadc/u (Base UI), Vite, bppairings v6 (bênteral)."
        }
      ]
    },
    {
      "id": "dev-scripts",
      "title": "Script NPM",
      "icon": "📦",
      "items": [
        {
          "title": "Dev, Build, Lint",
          "content": "npm run dev (máy chủ phát triển tại localhost:3000), npm run build (bản dựng production), npm run lint (ESLint), npm test (chạy Vitest một lần), npm run test:watch (Vitest ở chế độ theo dõi)."
        },
        {
          "title": "Tải các tệp nhị phân bên ngoài",
          "content": "npm run install-bbp tải tệp thực thi bbpPairings vào ./bin/. npm run install-javafo tải chương trình xếp cặp thay thế JaVaFo. Thiếu chúng, việc xếp cặp hệ Thụy Sĩ sẽ thất bại."
        },
        {
          "title": "Dữ liệu mẫu (seed)",
          "content": "npm run seed chạy prisma/seed.ts và tạo khoảng 70 giải đấu mẫu thuộc cả bảy thể thức (mọi trạng thái), cùng một sự kiện và hai danh sách hệ số. Tất cả đều có tiền tố 'DEMO ' (slug 'demo-…'); các dòng 'TEST ' của lần seed cũ được dọn đi. Phiên bản ngoại tuyến tải cùng dữ liệu này từ danh sách giải đấu trống của nó ('Tải các giải đấu mẫu') và xoá lại đúng dữ liệu đó."
        },
        {
          "title": "Kiểm thử đầu cuối (E2E)",
          "content": "npm run test:e2e khởi chạy bộ kiểm thử Playwright qua ./e2e/run.sh. test:e2e:api chỉ chạy trình điều khiển API, test:e2e:ui chỉ chạy trình điều khiển UI. Cả hai dùng chung dữ liệu kiểm thử trong e2e/fixtures/."
        }
      ]
    },
    {
      "id": "dev-prisma",
      "title": "Cơ sở dữ liệu và Prisma",
      "icon": "🗄️",
      "items": [
        {
          "title": "Tạo migration",
          "content": "npx prisma di trú dev -- name < name> tạo ra một cuộc di cư mới từ prisma/schema đã được sửa đổi. lăng kính và áp dụng nó vào dev DB."
        },
        {
          "title": "Tạo lại client",
          "content": "npx prsma tạo ra sự tươi tỉnh cho khách hàng của Prisma. Đường dẫn xuất: sc/genated/prisma — theo quy ước khách hàng sống ở đó, chứ không phải ở node modules."
        },
        {
          "title": "Các model trong schema",
          "content": "Mô hình lõi: Người dùng, cuộc thi đấu, kỳ thủ, Đội/TeamMMmMMber, Round, Piairing, TeamPairing/BoardPairing. Cấu hình: TiefadigConfig, phân loạiConfig, Giải thưởng, Báo cáo tình hình. Quản trị/p: JobRun, BattleColcomator, lỗi thông báo, dự phòng, MagicLikToken, mật khẩu Reset Token."
        },
        {
          "title": "Postgres cục bộ",
          "content": "docker soạn thảo -d bắt đầu PostgreQL 16 container cộng với các hỗ trợ và OOOOM-watcher phụ xe. Hồ sơ Caddy chỉ kích hoạt trong 'prod'."
        }
      ]
    },
    {
      "id": "dev-tests",
      "title": "Kiểm thử",
      "icon": "🧪",
      "items": [
        {
          "title": "Thiết lập Vitest",
          "content": "vi thử.config.ts đã bật toàn cục (không mô tả/nó/không cần thiết nhập khẩu) và cũng biết bí danh '@/'. Tập tin thiết lập: sc/te/ setup-intl.ts (i18n fixtures)."
        },
        {
          "title": "Chạy một kiểm thử riêng lẻ",
          "content": "npx vi thử chạy sc/lib/tategory — toàn bộ thư mục. Npx vi thử chạy src/lib/tie break/koya.t.ts — một file. Thử ra trực tiếp trong thử thư mục bên cạnh nguồn."
        },
        {
          "title": "Dữ liệu mẫu TRF thực tế",
          "content": "e2e/fixtures/ chứa 11 tệp TRF thật từ SwissChess cho bộ smoke test. Khi thay đổi I/O định dạng tệp, hãy luôn kiểm thử với tệp thật do phần mềm tạo ra, không chỉ với mẫu tự làm thủ công.",
          "badges": [
            "TRF",
            "Real-world"
          ]
        },
        {
          "title": "Playwright (E2E)",
          "content": "e2e/run.sh biết các \"api\" và \"y\" tài xế. Mẫu chiến lược cho phép cùng một trường hợp thử nghiệm như một yêu cầu HTTP hoặc thông qua UI — phản hồi nhanh và hồi quy thực tế trong một phòng."
        }
      ]
    },
    {
      "id": "dev-extending",
      "title": "Điểm mở rộng",
      "icon": "🧩",
      "items": [
        {
          "title": "Thêm chương trình xếp cặp",
          "content": "Tạo một chương trình xếp cặp mới thực hiện giao diện máy trong sc/lib/paring/ và đăng ký nó trong engine.ts. Liên lạc thông qua TRF (trf-traps.ts.ts.ts) - Round-Roin sử dụng bảng Berger và không cần hệ nhị phân bên ngoài."
        },
        {
          "title": "Thêm hệ số phụ",
          "content": "Ghi một chức năng tinh khiết trong src/lib/tie break/ với chữ ký ( văn bản: Tip breakContext) => số [] và đăng ký nó trong đăng ký.ts.t. Đối với các biến thể nhóm phản ánh nó trong tập thể.ts/team-culator.t.t. Kiểm tra trong các loại."
        },
        {
          "title": "Bộ lọc hạng mục",
          "content": "src/lib/category/ định nghĩa bốn loại bộ lọc: AGE (trẻ), AGE_MIN (cao tuổi), RATING và GRADE (khoảng lớp học). Bộ lọc mới theo cùng một mẫu: hàm thuần + Zod schema trong src/lib/validations/."
        }
      ]
    },
    {
      "id": "dev-i18n",
      "title": "Quốc tế hóa",
      "icon": "🌍",
      "items": [
        {
          "title": "Thiết lập next-intl",
          "content": "Intl tiếp theo với địa phương mặc định là Đức, dựa vào cookie, không có tiền tố URL. Các bản dịch trực tiếp trong tin nhắn/de.json và tin nhắn/en.json. Dịch vụ- bên cạnh máy phục vụ thông qua getTsation() from next- intl/ Server."
        },
        {
          "title": "Trang trợ giúp được tách riêng",
          "content": "Trang trợ giúp này (src/app/help/content.ts) cố ý có các chuỗi riêng (contentDe và contentEn), không nằm trong messages/. Nhờ vậy, văn bản trợ giúp trong ứng dụng và trang tổng quan trợ giúp được tách biệt — bài kiểm thử src/i18n/__tests__/tournament-help-keys.test.ts bảo vệ ranh giới này."
        }
      ]
    },
    {
      "id": "dev-instrumentation",
      "title": "Instrumentation và xác thực",
      "icon": "🔬",
      "items": [
        {
          "title": "Hook khởi động máy chủ",
          "content": "src/instrumentation.ts triển khai register() của Next.js (kiểm tra biến môi trường, khởi tạo admin, các cron DWZ + dọn dẹp bản sao lưu, trình xử lý unhandledRejection/uncaughtException) và onRequestError(), hàm chuyển tiếp lỗi của route handler đến bộ thông báo admin."
        },
        {
          "title": "Hàm hỗ trợ xác thực",
          "content": "sc/lib/auth-helpers.ts cung cấp yêu cầuAuth(), yêu cầuTournamentAcations () (chủ sở hữu và liên lạc viên) và yêu cầuAdmin() (chức vụ ADMIN). Các tuyến đường ADI nên luôn được bảo vệ bởi một trong những người giúp việc thay vì kiểm tra quảng cáo."
        },
        {
          "title": "Thông báo cho quản trị viên",
          "content": "sc/lib/Notif/tize-admins là điểm nhập trung tâm để cảnh báo. Nó không bao giờ được ném, biến dạng bởi dấu vân tay+tategory+window, và được kết nối bằng SMPS. Các phân loại được duy trì theo src/lib/tlition/categories.ts (HTTP 5X, backUP FAILAD, iMPORT FAIL OF TRANSLATORS"
        }
      ]
    }
  ]
};
