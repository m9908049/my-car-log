# 내 차 정비일지

차종에 맞는 소모품 교환·점검 시기를 알려 주는 정비일지. 휴대폰 홈 화면에 추가해 앱처럼 씁니다.

- 주소: https://m9908049.github.io/my-car-log/
- `src/index.html` 화면과 계산. 이 파일을 고치고 `python3 build.py`를 실행하면 `web/index.html`이 만들어집니다(배포 때도 자동 실행).
- `web/host.js` 로그인, 저장소, 알람, 사진을 Supabase에 연결
- `supabase/migrations` 저장 구조와 보안 규칙, `supabase/functions` 가입·알람·사진 인식
- `supabase/seed/rules.json` 차종별 교환 주기와 근거 자료. 차종을 늘릴 때는 여기에 더하고 `rules` 표에 반영합니다.

개인 기록(차량번호, 정비 이력)은 이 저장소에 없고, 로그인한 본인만 볼 수 있도록 Supabase에 저장됩니다.
사진 인식은 Supabase 비밀값 `ANTHROPIC_API_KEY`를 넣어야 켜집니다.
