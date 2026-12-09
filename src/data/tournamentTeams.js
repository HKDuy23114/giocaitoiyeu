/**
 * Danh sách Đội thi đấu & tài khoản Discord thành viên của mùa giải.
 * - `name`: Tên đội hiển thị trong gợi ý tạo phòng và đối chiếu phòng đấu.
 * - `members`: Danh sách Discord username (ví dụ "kade_2004") hoặc Discord User ID (17–20 chữ số).
 *   Thành viên có mặt trong danh sách này sẽ được tự động nhận diện đội ở /rooms
 *   và miễn nhập mật khẩu khi vào phòng đấu của đội mình.
 */
export const TOURNAMENT_TEAMS = [
  {
    name: "Coffee And Tea",
    members: ["kade_2004", "idk112"],
  },
  {
    name: "Black Friday",
    members: ["noname191", "unless"],
  },
];
