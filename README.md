# 실험 통합 플랫폼 프런트엔드

React + Vite 프런트엔드입니다. 학생·교사·관리자 로그인, 실험 선택, 수학적 모델링 화면, 관리자 설정 및 GROUP 결과 화면을 제공합니다. 백엔드는 별도 저장소로 관리합니다.

## 로컬 실행

1. Firebase 프로젝트에서 이메일/비밀번호 인증을 활성화하고 웹 앱을 등록합니다.
2. `.env.example`을 `.env`로 복사하고 Firebase 웹 앱 설정과 `VITE_API_BASE_URL`을 입력합니다.
3. `npm install` 후 `npm run dev`를 실행합니다.

백엔드 기본 주소는 `http://localhost:8000`입니다. 실제 로그인에는 백엔드가 생성한 계정과 Firebase 설정이 필요합니다.

## 확인

`npm run build`

## Netlify 배포

이 저장소를 Netlify에 연결합니다. `netlify.toml`이 빌드 명령 `npm run build`, 게시 디렉터리 `dist`, 단일 페이지 앱 리다이렉트를 설정합니다. Netlify 환경 변수에 `.env.example`의 `VITE_` 항목을 등록하고, `VITE_API_BASE_URL`은 배포된 백엔드 주소로 설정합니다.

실험 요구사항은 주 작업 공간의 `PROJECT_BRIEF.md`에서 관리합니다.
