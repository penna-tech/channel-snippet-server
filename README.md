# Channel Talk Snippet Server

채널톡 Snippet 기능을 활용한 **매크로 자동 추천 + 답변 초안 생성** 서버입니다.

## 기능

- 매니저가 상담을 열면 자동으로 매크로 추천
- 고객 문의 내용 기반 AI 매크로 매칭
- 답변 초안 자동 생성
- 과거 상담 이력 요약 + 링크

## 배포 방법 (Vercel)

### 1. GitHub에 올리기
```bash
git init
git add .
git commit -m "first commit"
git remote add origin https://github.com/{your-name}/snippet-server.git
git push -u origin main
```

### 2. Vercel 배포
1. [vercel.com](https://vercel.com) → GitHub 로그인
2. **Add New Project** → 저장소 선택
3. **Deploy** 클릭

### 3. 환경변수 설정
Vercel 대시보드 → Settings → Environment Variables에 아래 추가:

| 변수명 | 설명 |
|---|---|
| `ANTHROPIC_API_KEY` | Anthropic API 키 (sk-ant-...) |
| `CHANNEL_ACCESS_KEY` | 채널톡 Open API Access Key |
| `CHANNEL_ACCESS_SECRET` | 채널톡 Open API Access Secret |
| `CHANNEL_WORKSPACE` | 채널톡 워크스페이스명 (예: pennaworld) |

### 4. 채널톡 Snippet 설정
1. 채널톡 관리자 → **[채널 설정] → [스니펫]**
2. **[+ 스니펫 추가]**
3. API URL에 배포된 Vercel URL 입력:
   ```
   https://your-project.vercel.app/api/snippet
   ```
4. 저장

## 파일 구조

```
snippet-server/
├── api/
│   └── snippet.js    ← 메인 서버 함수
├── package.json
├── vercel.json
└── README.md
```

## 동작 흐름

```
매니저가 상담 열기
      ↓
Initialize Request → /api/snippet
      ↓
① 현재 상담 메시지 분석
② 과거 상담 이력 조회
③ Claude AI로 매크로 추천
      ↓
Snippet UI에 결과 표시
      ↓
매니저가 버튼 클릭 (Submit)
      ↓
답변 초안 생성 or 매크로 재추천
```
