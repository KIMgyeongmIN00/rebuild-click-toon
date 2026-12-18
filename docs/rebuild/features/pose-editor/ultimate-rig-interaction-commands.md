# 신규 리그 조작 명령과 한계

아래 표는 `/studio/new-rig` 실험실의 명령을 다룬다. 새 리그는 일반 작업실에서도 쓴다. 작업실의 [관절 점](../../../../components/pose-editor/workshop/joint-overlay.tsx)은 손목·발목을 끌 때 [해석 IK](../../../../lib/pose/ultimate-rig-limb-ik.ts)의 `solveLimbIkAnalytic`을 호출한다. W 모드에서는 축 화살표로 이동 방향을 제한할 수 있다. 손·발 고정은 편집 중에만 유지하며 저장 장면에는 포함하지 않는다.

| 명령 | 구현 | 입력과 결과 |
| --- | --- | --- |
| 팔다리 목표 이동 | `solveUltimateLimbIk(scene, effector, target, tolerance, enforceLimits = true)` | 손목·발목 목표의 월드 좌표를 받아 해당 팔·다리 두 관절의 제한된 Euler 회전을 반환한다. 도달 불가일 때 잔차와 `reached=false`를 반환한다. 입력 `scene`은 독립 리그 복제본이어야 하며 두 뼈의 회전을 변경한다. |
| 키 배율 | `clampFigureScale(scale)` | 1은 원본 배율, 허용 범위 0.5~2다. 실제 cm 신장이 아니다. |
| 앉는 깊이 | `applySquat(pose, depth, geometry)` | 0~1을 GLB 다리 길이와 기존 무릎·고관절·발목 회전 제한에 맞게 계산한다. 좌우 다리 여섯 관절의 기존 회전을 덮어쓴다. |
| 바닥 정렬 | `groundRootOffset(pointYs, floorY)` | 가장 낮은 제공 지지점과 바닥 간 차이를 반환한다. 작업실에서는 포즈 변경 후 변형된 메시의 꼭짓점을 검사해 최저점을 바닥에 맞춘다. 중력 시뮬레이션이나 균형 계산이 아니다. |
| 충돌 기하 | `rig-contact-geometry.ts` | 구체·캡슐 간 거리와 겹침, 접촉 후보 및 일부 병진 제한을 계산한다. 작업실의 인물 간 충돌 처리에는 아직 연결되지 않았다. |

스쿼트 수식은 수직 골반과 좌우 동일한 다리 형상을 전제한다. 실험실의 IK는 반복 수치 최적화이므로 도달 가능한 목표라도 최적해를 보장하지 않는다. 실험실의 드래그 평면은 카메라에 평행하다. 모든 관절 각도 제한은 실험값이다.

현재 바닥 정렬은 메시 꼭짓점을 바닥 위로 옮기는 위치 보정이다. 발 고정·발바닥 면 전체의 접촉, 균형, 연속 충돌 방지와 물리 중력은 보장하지 않는다. 인물 간·자가 충돌 해소, 접촉 시 자동 정렬 및 실제 피부 변형 메시의 충돌 보장은 미구현이다. 캡슐 근사만으로 완벽한 충돌 처리를 주장해서는 안 된다.

`node --test scripts/test-two-bone-ik.cjs scripts/test-ultimate-rig-ik.cjs scripts/test-ultimate-commands.cjs scripts/test-rig-contact-geometry.cjs`로 수학 및 GLB 골격 테스트를 실행할 수 있다. 브라우저에서의 다양한 카메라 각도, 손가락·두 인물 접촉, 터치 기기, 실제 메시 변형과 성능은 별도 검증한다.
