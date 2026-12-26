[루트 AGENTS.md](../../../AGENTS.md)

# DB 변수 전체 색인

적은 날: 2026-12-26

[변수로 보는 테스트 조건](test-conditions.md)의 부록이다. DB 테이블의 모든 열이 어디서 쓰이고 읽히는지 SQL 함수와 `app`·`lib` 코드에서 자동으로 뽑았다. `코드 글꼴`은 DB 함수, 나머지는 API나 파일이다.

자동 추출이므로 다음은 빠질 수 있다: `select("*")`나 상수로 묶은 열 목록을 읽는 코드, 기본값과 연쇄 삭제로 바뀌는 값, 같은 함수 안에서 이름이 같은 다른 변수. '—'는 **찾지 못했다**는 뜻이며, 쓰지 않는다고 판단하기 전에 코드를 확인한다.

## `characters`

행을 직접 지우는 곳: api/characters/from-concept

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `id` | api/characters/from-concept, api/characters | `delete_account_v2`, `enqueue_metered_generation`, `enqueue_quality_retry`, `generation_character_snapshot`, `image_owner_can_read`, `soft_delete_character`, api/characters/[id]/adopt-concept, api/characters/[id], api/characters/from-concept, api/characters, api/generate, api/generations/[id]/scene, api/generations, api/usage/history, lib/generation/characters.ts |
| `owner` | api/characters/from-concept, api/characters | `delete_account_v2`, `enqueue_metered_generation`, `enqueue_quality_retry`, `generation_character_snapshot`, `image_owner_can_read`, `soft_delete_character`, api/characters/[id]/adopt-concept, api/characters/[id], api/characters/from-concept, api/characters, api/generate, api/generations/[id]/scene, api/generations, api/usage/history |
| `name` | api/characters/from-concept, api/characters | `generation_character_snapshot`, api/generations, api/usage/history |
| `ref_path` | api/characters/[id]/adopt-concept, api/characters/from-concept, api/characters | `delete_account_v2`, `generation_character_snapshot`, `image_owner_can_read`, api/characters/[id]/adopt-concept |
| `thumb_path` | api/characters/[id]/adopt-concept, api/characters/from-concept, api/characters | `delete_account_v2`, `image_owner_can_read` |
| `meta` | api/characters/from-concept, api/characters | `generation_character_snapshot` |
| `created_at` | — | `delete_account_v2`, `enqueue_metered_generation`, api/characters |
| `updated_at` | `soft_delete_character`, api/characters/[id]/adopt-concept | — |
| `deleted_at` | `soft_delete_character` | `enqueue_metered_generation`, `generation_character_snapshot`, `image_owner_can_read`, `soft_delete_character`, api/characters/[id]/adopt-concept, api/characters/[id], api/characters, api/generate, api/generations/[id]/scene, api/generations, api/usage/history |

## `character_assets`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `id` | api/characters/[id]/adopt-concept, api/characters/from-concept | `delete_account_v2`, `image_owner_can_read` |
| `character_id` | api/characters/[id]/adopt-concept, api/characters/from-concept | `image_owner_can_read` |
| `owner` | api/characters/[id]/adopt-concept, api/characters/from-concept | `delete_account_v2`, `image_owner_can_read` |
| `kind` | api/characters/[id]/adopt-concept, api/characters/from-concept | `delete_account_v2` |
| `path` | api/characters/[id]/adopt-concept, api/characters/from-concept | `delete_account_v2`, `image_owner_can_read` |
| `sort` | api/characters/[id]/adopt-concept, api/characters/from-concept | — |
| `created_at` | — | `delete_account_v2` |

## `generations`

행을 직접 지우는 곳: api/generations/[id]

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `id` | api/generations/[id]/title, api/generations/[id]/visibility, lib/generation/finalize.ts | `begin_generation_submission`, `charge_generation_credit`, `claim_generation_execution`, `claim_generation_publish`, `confirm_generation_result`, `creator_works`, `creator_works_page_v2`, `delete_account_v2`, `enqueue_metered_generation`, `enqueue_quality_retry`, `fail_generation_atomic`, `feedback_generation_owner`, `finish_generation_publish`, `generation_delivery_audit`, `generation_reap_candidates`, `generation_recovery_candidates`, `generation_refund_audit`, `image_owner_can_read`, `match_pose_examples`, `popular_by_likes`, `record_generation_delivery_failure`, `record_generation_rag`, `release_generation_execution`, `release_generation_result`, `reserve_generation_result`, `saved_pose_result_is_own`, `store_pose_examples`, `store_visual_index_result`, `unlink_saved_pose_result`, admin/generations 화면, api/characters/[id]/adopt-concept, api/characters/[id], api/compositions/popular, api/generate, api/generations/[id]/like, api/generations/[id]/retry, api/generations/[id], api/generations/[id]/scene, api/generations/[id]/thumb, api/generations, api/jobs/run, api/usage/history, lib/generation/finalize.ts, lib/generation/run.ts, lib/jobs/demo.ts, lib/rag/index-job.ts, lib/rag/pose-example-index.ts, lib/server/feed.ts, lib/server/public-images.ts |
| `character_id` | `enqueue_metered_generation`, `enqueue_quality_retry` | `enqueue_metered_generation`, `enqueue_quality_retry`, `image_owner_can_read`, api/characters/[id]/adopt-concept, api/usage/history, lib/jobs/demo.ts |
| `owner` | `enqueue_metered_generation`, `enqueue_quality_retry`, lib/generation/finalize.ts | `creator_works`, `creator_works_page_v2`, `delete_account_v2`, `enqueue_metered_generation`, `enqueue_quality_retry`, `fail_generation_atomic`, `feedback_generation_owner`, `generation_refund_audit`, `image_owner_can_read`, `match_pose_examples`, `record_generation_rag`, `saved_pose_result_is_own`, `store_pose_examples`, `store_visual_index_result`, api/characters/[id]/adopt-concept, api/characters/[id], api/generate, api/generations/[id]/retry, api/generations/[id], api/generations/[id]/scene, api/generations/[id]/thumb, api/generations/[id]/title, api/generations/[id]/visibility, api/generations, api/usage/history, lib/rag/index-job.ts, lib/rag/pose-example-index.ts, lib/server/public-images.ts |
| `provider` | `enqueue_metered_generation`, `enqueue_quality_retry`, lib/generation/finalize.ts | `delete_account_v2`, `enqueue_metered_generation`, `enqueue_quality_retry`, `fail_generation_atomic`, admin/generations 화면 |
| `kind` | `enqueue_metered_generation`, `enqueue_quality_retry`, lib/generation/finalize.ts | `charge_generation_credit`, `creator_works`, `creator_works_page_v2`, `delete_account_v2`, `enqueue_metered_generation`, `enqueue_quality_retry`, `fail_generation_atomic`, `feedback_generation_owner`, `match_pose_examples`, `record_generation_rag`, `store_pose_examples`, admin/generations 화면, api/generations/[id]/scene, api/usage/history, lib/jobs/demo.ts, lib/rag/index-job.ts, lib/rag/pose-example-index.ts |
| `status` | `claim_generation_execution`, `enqueue_metered_generation`, `enqueue_quality_retry`, `fail_generation_atomic`, `release_generation_execution`, lib/generation/finalize.ts | `begin_generation_submission`, `claim_generation_execution`, `claim_generation_publish`, `confirm_generation_result`, `creator_works`, `creator_works_page_v2`, `delete_account_v2`, `enqueue_metered_generation`, `enqueue_quality_retry`, `fail_generation_atomic`, `feedback_generation_owner`, `finish_generation_publish`, `generation_delivery_audit`, `generation_reap_candidates`, `generation_recovery_candidates`, `generation_refund_audit`, `image_owner_can_read`, `match_pose_examples`, `popular_by_likes`, `record_generation_delivery_failure`, `record_generation_rag`, `release_generation_execution`, `release_generation_result`, `reserve_generation_result`, `saved_pose_result_is_own`, `store_pose_examples`, `store_visual_index_result`, admin/generations 화면, api/characters/[id]/adopt-concept, api/compositions/popular, api/generations/[id]/like, api/generations/[id]/retry, api/generations/[id], api/generations/[id]/scene, api/generations/[id]/thumb, api/generations/[id]/title, api/generations/[id]/visibility, api/generations, api/jobs/run, api/usage/history, lib/rag/index-job.ts, lib/rag/pose-example-index.ts, lib/server/feed.ts, lib/server/public-images.ts |
| `model` | lib/generation/finalize.ts | `delete_account_v2`, `feedback_generation_owner`, `record_generation_rag`, `store_pose_examples`, admin/generations 화면, lib/rag/index-job.ts, lib/rag/pose-example-index.ts |
| `prompt` | lib/generation/finalize.ts | — |
| `pose` | `enqueue_metered_generation`, `enqueue_quality_retry` | `charge_generation_credit`, `creator_works`, `creator_works_page_v2`, `delete_account_v2`, `enqueue_metered_generation`, `enqueue_quality_retry`, `feedback_generation_owner`, `image_owner_can_read`, `match_pose_examples`, `popular_by_likes`, `record_generation_rag`, `store_pose_examples`, api/compositions/popular, api/generations/[id]/retry, api/generations/[id]/scene, api/usage/history, lib/jobs/demo.ts, lib/rag/pose-example-index.ts |
| `figure_layout` | `enqueue_metered_generation`, `enqueue_quality_retry` | `enqueue_metered_generation`, `enqueue_quality_retry` |
| `result_path` | lib/generation/finalize.ts | `confirm_generation_result`, `creator_works`, `creator_works_page_v2`, `delete_account_v2`, `fail_generation_atomic`, `generation_refund_audit`, `image_owner_can_read`, `match_pose_examples`, `popular_by_likes`, `release_generation_result`, `reserve_generation_result`, `store_pose_examples`, `store_visual_index_result`, api/characters/[id]/adopt-concept, api/compositions/popular, api/generations/[id], api/usage/history, lib/rag/index-job.ts, lib/rag/pose-example-index.ts, lib/server/public-images.ts |
| `render_path` | `enqueue_metered_generation`, `enqueue_quality_retry` | `delete_account_v2`, `enqueue_quality_retry`, api/generate |
| `extra_prompt` | `enqueue_metered_generation`, `enqueue_quality_retry` | `enqueue_metered_generation`, `enqueue_quality_retry`, api/generations/[id]/scene |
| `error_message` | `fail_generation_atomic`, lib/generation/finalize.ts | api/usage/history |
| `idempotency_key` | `enqueue_metered_generation`, `enqueue_quality_retry` | `enqueue_metered_generation`, `enqueue_quality_retry` |
| `attempts` | `claim_generation_execution` | `claim_generation_execution`, `claim_generation_publish`, admin/generations 화면 |
| `created_at` | lib/generation/finalize.ts | `claim_generation_publish`, `creator_works`, `creator_works_page_v2`, `delete_account_v2`, `enqueue_metered_generation`, `fail_generation_atomic`, `generation_delivery_audit`, `popular_by_likes`, `record_generation_delivery_failure`, admin/generations 화면, api/characters/[id], api/generations, api/usage/history |
| `updated_at` | `begin_generation_submission`, `claim_generation_execution`, `fail_generation_atomic`, `release_generation_execution`, lib/generation/finalize.ts | `fail_generation_atomic`, `generation_reap_candidates`, `store_pose_examples`, admin/generations 화면 |
| `input_snapshot_required` | `enqueue_metered_generation`, `enqueue_quality_retry` | — |
| `title` | api/generations/[id]/title | lib/server/feed.ts |
| `execution_id` | `claim_generation_execution`, `release_generation_execution` | `begin_generation_submission`, `claim_generation_execution`, `confirm_generation_result`, `fail_generation_atomic`, `finish_generation_publish`, `generation_recovery_candidates`, `record_generation_delivery_failure`, `release_generation_execution`, `release_generation_result`, `reserve_generation_result` |
| `execution_expires_at` | `begin_generation_submission`, `claim_generation_execution`, `confirm_generation_result`, `finish_generation_publish`, `record_generation_delivery_failure`, `release_generation_execution`, `release_generation_result`, `reserve_generation_result` | `claim_generation_execution`, `generation_delivery_audit`, `generation_recovery_candidates` |
| `execution_result_path` | `release_generation_result`, `reserve_generation_result` | `claim_generation_execution`, `confirm_generation_result`, `fail_generation_atomic`, `generation_delivery_audit`, `generation_refund_audit`, `release_generation_result`, `reserve_generation_result` |
| `execution_stage` | `begin_generation_submission`, `claim_generation_execution`, `confirm_generation_result`, `release_generation_execution`, `release_generation_result`, `reserve_generation_result` | `begin_generation_submission`, `claim_generation_execution`, `generation_delivery_audit`, `release_generation_execution`, `reserve_generation_result` |
| `execution_output` | `release_generation_result`, `reserve_generation_result` | `claim_generation_execution` |
| `visibility` | api/generations/[id]/visibility | `creator_works`, `creator_works_page_v2`, `match_pose_examples`, `popular_by_likes`, `store_visual_index_result`, api/compositions/popular, api/generations/[id]/like, lib/server/feed.ts, lib/server/public-images.ts |
| `published_at` | `generation_visibility_guard` | `creator_works`, `creator_works_page_v2` |

## `generation_characters`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `generation_id` | `enqueue_metered_generation`, `enqueue_quality_retry` | `enqueue_metered_generation`, `enqueue_quality_retry`, api/characters/[id], api/usage/history |
| `character_id` | `enqueue_metered_generation`, `enqueue_quality_retry` | `enqueue_metered_generation`, `enqueue_quality_retry`, api/characters/[id], api/usage/history |
| `owner` | `enqueue_metered_generation`, `enqueue_quality_retry` | `enqueue_metered_generation`, `enqueue_quality_retry`, api/usage/history |
| `sort` | `enqueue_metered_generation`, `enqueue_quality_retry` | `enqueue_metered_generation`, `enqueue_quality_retry`, api/usage/history |

## `job_outbox`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `id` | — | `claim_generation_execution`, `claim_generation_publish`, `enqueue_metered_generation`, `enqueue_quality_retry`, `finish_generation_publish`, `generation_delivery_audit`, `record_generation_delivery_failure`, `release_generation_execution`, `retry_generation_publish` |
| `generation_id` | `enqueue_metered_generation`, `enqueue_quality_retry` | `claim_generation_execution`, `claim_generation_publish`, `enqueue_generation_for_publish`, `enqueue_metered_generation`, `enqueue_quality_retry`, `enqueue_quality_retry_for_publish`, `finish_generation_publish`, `generation_delivery_audit`, `record_generation_delivery_failure`, `release_generation_execution`, lib/jobs/demo.ts |
| `payload` | `enqueue_metered_generation`, `enqueue_quality_retry` | — |
| `status` | `claim_generation_publish`, `finish_generation_publish`, `retry_generation_publish`, lib/jobs/demo.ts | `claim_generation_execution`, `claim_generation_publish`, `enqueue_generation_for_publish`, `enqueue_metered_generation`, `enqueue_quality_retry`, `enqueue_quality_retry_for_publish`, `finish_generation_publish`, `generation_delivery_audit`, `record_generation_delivery_failure`, `release_generation_execution`, `retry_generation_publish` |
| `attempts` | `claim_generation_publish` | `claim_generation_execution`, `claim_generation_publish`, `retry_generation_publish` |
| `created_at` | — | `claim_generation_publish`, `enqueue_generation_for_publish`, `enqueue_metered_generation`, `enqueue_quality_retry_for_publish`, `generation_delivery_audit`, `record_generation_delivery_failure` |
| `sent_at` | `finish_generation_publish`, lib/jobs/demo.ts | `generation_delivery_audit` |
| `mode` | `enqueue_generation_for_publish`, `enqueue_quality_retry_for_publish` | `claim_generation_execution`, `claim_generation_publish`, `enqueue_generation_for_publish`, `enqueue_quality_retry_for_publish`, `generation_delivery_audit`, `release_generation_execution` |
| `publish_after` | `enqueue_generation_for_publish`, `enqueue_quality_retry_for_publish`, `retry_generation_publish` | `claim_generation_publish` |
| `lease_token` | `claim_generation_publish`, `finish_generation_publish`, `retry_generation_publish` | `claim_generation_publish`, `finish_generation_publish`, `retry_generation_publish` |
| `lease_expires_at` | `claim_generation_publish`, `finish_generation_publish`, `retry_generation_publish` | `claim_generation_publish` |
| `publish_round` | `claim_generation_publish` | `claim_generation_publish` |
| `message_id` | `finish_generation_publish` | `record_generation_delivery_failure` |
| `delivery_expires_at` | `finish_generation_publish`, `record_generation_delivery_failure` | `claim_generation_execution`, `claim_generation_publish`, `release_generation_execution` |
| `last_error` | `finish_generation_publish`, `record_generation_delivery_failure`, `retry_generation_publish` | — |

## `wallets`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `user_id` | `activate_paid_plan`, `charge_generation_credit`, `handle_new_user` | `activate_paid_plan`, `cancel_payapp_order`, `charge_generation_credit`, `credit_refund`, `credit_status`, `delete_account_v2`, `expire_paid_credits`, `fail_generation_atomic`, `handle_new_user`, `payapp_refund_quote`, api/wallet |
| `balance` | `activate_paid_plan`, `cancel_payapp_order`, `charge_generation_credit`, `credit_refund`, `expire_paid_credits`, `fail_generation_atomic` | `activate_paid_plan`, `cancel_payapp_order`, `charge_generation_credit`, `credit_refund`, `credit_status`, `delete_account_v2`, `expire_paid_credits`, `fail_generation_atomic`, `payapp_refund_quote`, api/wallet |
| `updated_at` | `activate_paid_plan`, `cancel_payapp_order`, `charge_generation_credit`, `credit_refund`, `expire_paid_credits` | `fail_generation_atomic` |
| `free_balance` | `charge_generation_credit`, `credit_refund` | — |
| `free_refilled_at` | — | — |

## `credit_ledger`

행을 직접 지우는 곳: `purge_withdrawn_account`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `id` | — | `activate_paid_plan`, `charge_generation_credit`, `fail_generation_atomic`, `generation_reap_candidates`, `generation_refund_audit`, `payapp_order_detail`, `purge_withdrawn_account`, api/usage/history, api/wallet/ledger |
| `user_id` | `activate_paid_plan`, `cancel_payapp_order`, `charge_generation_credit`, `credit_refund`, `expire_paid_credits`, `fail_generation_atomic` | `activate_paid_plan`, `cancel_payapp_order`, `charge_generation_credit`, `credit_refund`, `expire_paid_credits`, `fail_generation_atomic`, `free_credits_in_use`, `generation_refund_audit`, `payapp_order_detail`, `purge_withdrawn_account`, api/usage/history, api/wallet/ledger |
| `delta` | `activate_paid_plan`, `cancel_payapp_order`, `charge_generation_credit`, `credit_refund`, `expire_paid_credits`, `fail_generation_atomic` | `credit_refund`, `fail_generation_atomic`, `free_credits_in_use`, `generation_refund_audit`, `payapp_order_detail`, api/usage/history, api/wallet/ledger |
| `reason` | `activate_paid_plan`, `cancel_payapp_order`, `charge_generation_credit`, `credit_refund`, `expire_paid_credits`, `fail_generation_atomic` | `activate_paid_plan`, `cancel_payapp_order`, `credit_refund`, `fail_generation_atomic`, `free_credits_in_use`, `generation_reap_candidates`, `generation_refund_audit`, `payapp_order_detail`, `purge_withdrawn_account`, api/wallet/ledger |
| `ref` | `activate_paid_plan`, `cancel_payapp_order`, `charge_generation_credit`, `credit_refund`, `expire_paid_credits`, `fail_generation_atomic`, `purge_withdrawn_account` | `activate_paid_plan`, `cancel_payapp_order`, `credit_refund`, `fail_generation_atomic`, `free_credits_in_use`, `generation_reap_candidates`, `generation_refund_audit`, `payapp_order_detail`, `purge_withdrawn_account`, api/usage/history, api/wallet/ledger |
| `created_at` | — | `fail_generation_atomic`, `free_credits_in_use`, `payapp_order_detail`, api/wallet/ledger |
| `bucket` | `activate_paid_plan`, `cancel_payapp_order`, `charge_generation_credit`, `credit_refund`, `expire_paid_credits`, `fail_generation_atomic` | `credit_refund`, `fail_generation_atomic`, `free_credits_in_use`, `generation_reap_candidates`, `generation_refund_audit`, `purge_withdrawn_account`, api/wallet/ledger |
| `generation_order_id` | `capture_generation_order`, `fail_generation_atomic`, `purge_withdrawn_account` | `fail_generation_atomic`, `generation_reap_candidates`, `generation_refund_audit`, `payapp_order_detail`, `purge_withdrawn_account` |
| `account_deleted_at` | `mark_payment_orders_detached` | `payapp_order_detail` |
| `former_user_id` | `mark_payment_orders_detached`, `purge_withdrawn_account` | `payapp_order_detail`, `purge_withdrawn_account` |

## `payment_orders`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `order_id` | `create_payapp_order` | `activate_paid_plan`, `begin_payapp_reopen`, `cancel_payapp_order`, `check_payapp_request`, `complete_payapp_order`, `credit_status`, `fail_generation_atomic`, `find_payapp_orders`, `finish_payapp_reopen`, `payapp_order_detail`, `payapp_refund_quote`, `validate_user_plan`, api/admin/payments/[orderId]/refund, api/payments/history, api/payments/payapp/orders/[orderId] |
| `user_id` | `create_payapp_order` | `activate_paid_plan`, `begin_payapp_reopen`, `cancel_payapp_order`, `check_payapp_request`, `complete_payapp_order`, `create_payapp_order`, `credit_status`, `fail_generation_atomic`, `find_payapp_orders`, `finish_payapp_reopen`, `payapp_order_detail`, `payapp_refund_quote`, `purge_withdrawn_account`, `validate_user_plan`, api/payments/history, api/payments/payapp/orders/[orderId] |
| `pack_id` | `create_payapp_order` | `activate_paid_plan`, `validate_user_plan`, api/payments/history, api/payments/payapp/orders/[orderId] |
| `amount` | `create_payapp_order` | `activate_paid_plan`, `check_payapp_request`, `complete_payapp_order`, `payapp_refund_quote`, api/admin/payments/[orderId]/refund, api/payments/history, api/payments/payapp/orders/[orderId] |
| `credits` | `create_payapp_order` | `activate_paid_plan`, `credit_status`, `payapp_order_detail`, `payapp_refund_quote`, api/payments/history, api/payments/payapp/orders/[orderId] |
| `status` | `cancel_payapp_order`, `complete_payapp_order`, `create_payapp_order`, `finish_payapp_reopen` | `activate_paid_plan`, `begin_payapp_reopen`, `cancel_payapp_order`, `check_payapp_request`, `complete_payapp_order`, `credit_status`, `fail_generation_atomic`, `finish_payapp_reopen`, `payapp_refund_quote`, `validate_user_plan`, api/admin/payments/[orderId]/refund, api/payments/history, api/payments/payapp/orders/[orderId] |
| `payment_key` | `cancel_payapp_order`, `complete_payapp_order` | `cancel_payapp_order`, `complete_payapp_order`, `find_payapp_orders`, api/admin/payments/[orderId]/refund |
| `method` | `complete_payapp_order` | api/payments/history, api/payments/payapp/orders/[orderId] |
| `approved_at` | `complete_payapp_order` | `payapp_refund_quote`, api/payments/history, api/payments/payapp/orders/[orderId] |
| `fail_code` | `begin_payapp_reopen`, `complete_payapp_order`, `finish_payapp_reopen` | `check_payapp_request`, `complete_payapp_order` |
| `fail_message` | `cancel_payapp_order`, `complete_payapp_order`, `finish_payapp_reopen` | api/payments/history |
| `created_at` | — | `fail_generation_atomic`, `find_payapp_orders`, `payapp_order_detail`, admin/payments 화면, api/payments/history |
| `updated_at` | `begin_payapp_reopen`, `cancel_payapp_order`, `complete_payapp_order`, `finish_payapp_reopen` | `fail_generation_atomic`, `validate_user_plan` |
| `provider` | `create_payapp_order` | `activate_paid_plan`, `begin_payapp_reopen`, `cancel_payapp_order`, `check_payapp_request`, `complete_payapp_order`, `fail_generation_atomic`, `find_payapp_orders`, `finish_payapp_reopen`, `payapp_order_detail`, `payapp_refund_quote`, admin/payments 화면, api/admin/payments/[orderId]/refund, api/payments/payapp/orders/[orderId] |
| `account_deleted_at` | `mark_payment_orders_detached` | `payapp_order_detail` |
| `former_user_id` | `mark_payment_orders_detached`, `purge_withdrawn_account` | `find_payapp_orders`, `payapp_order_detail`, `purge_withdrawn_account` |

## `generation_policy_events`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `generation_id` | `enqueue_metered_generation`, `enqueue_quality_retry` | `enqueue_metered_generation`, `enqueue_quality_retry`, api/generations/[id], api/usage/history, lib/generation/characters.ts |
| `owner` | `enqueue_metered_generation`, `enqueue_quality_retry` | `enqueue_metered_generation`, `enqueue_quality_retry`, `hourly_usage_status`, api/generations/[id], api/usage/history, lib/generation/characters.ts |
| `root_id` | `enqueue_metered_generation`, `enqueue_quality_retry` | `enqueue_quality_retry`, api/generations/[id] |
| `event_kind` | `enqueue_metered_generation`, `enqueue_quality_retry` | `enqueue_metered_generation`, `enqueue_quality_retry`, `hourly_usage_status`, api/generations/[id], api/usage/history |
| `idempotency_key` | `enqueue_metered_generation`, `enqueue_quality_retry` | `enqueue_metered_generation`, `enqueue_quality_retry` |
| `character_snapshot` | `enqueue_metered_generation`, `enqueue_quality_retry` | `enqueue_quality_retry`, api/generations/[id], lib/generation/characters.ts |
| `created_at` | — | `enqueue_metered_generation`, `hourly_usage_status` |

## `reference_pose_policy_events`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `id` | — | api/usage/history |
| `owner` | `reserve_reference_pose_analysis` | `hourly_usage_status`, `reserve_reference_pose_analysis`, api/usage/history |
| `created_at` | — | `hourly_usage_status`, `reserve_reference_pose_analysis`, api/usage/history |

## `plans`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `id` | — | `activate_paid_plan`, `active_paid_order`, `create_payapp_order`, `credit_status`, `effective_plan_id`, `free_credits_available`, `validate_user_plan` |
| `name` | — | `credit_status` |
| `kind` | — | `activate_paid_plan`, `active_paid_order`, `credit_status`, `effective_plan_id`, `validate_user_plan` |
| `price_krw` | — | `activate_paid_plan`, `create_payapp_order` |
| `monthly_credits` | — | `activate_paid_plan`, `create_payapp_order`, `credit_status` |
| `daily_free_credits` | — | `credit_status`, `free_credits_available` |
| `sort` | — | `payapp_catalog` |

## `user_plans`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `user_id` | `activate_paid_plan`, `grant_admin_plan`, `handle_new_user` | `activate_paid_plan`, `active_paid_order`, `cancel_payapp_order`, `check_payapp_request`, `complete_payapp_order`, `create_payapp_order`, `credit_status`, `delete_account_v2`, `effective_plan_id`, `expire_paid_credits`, `grant_admin_plan`, `handle_new_user`, `is_hourly_test_exempt`, `revoke_admin_plan`, pricing 화면 |
| `plan_id` | `activate_paid_plan`, `cancel_payapp_order`, `grant_admin_plan`, `handle_new_user`, `revoke_admin_plan` | `activate_paid_plan`, `active_paid_order`, `check_payapp_request`, `complete_payapp_order`, `create_payapp_order`, `credit_status`, `delete_account_v2`, `effective_plan_id`, `grant_admin_plan`, `is_hourly_test_exempt`, `revoke_admin_plan` |
| `source` | `activate_paid_plan`, `cancel_payapp_order`, `grant_admin_plan`, `handle_new_user`, `revoke_admin_plan` | `activate_paid_plan`, `grant_admin_plan` |
| `payment_order_id` | `activate_paid_plan` | `activate_paid_plan`, `active_paid_order`, `cancel_payapp_order`, `expire_paid_credits` |
| `current_period_end` | `activate_paid_plan` | `activate_paid_plan`, `active_paid_order`, `credit_status`, `delete_account_v2`, `effective_plan_id`, pricing 화면 |
| `updated_at` | — | — |

## `reference_pose_usage`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `id` | — | — |
| `owner` | lib/pose/reference-pose-usage.ts | — |
| `model` | lib/pose/reference-pose-usage.ts | — |
| `outcome` | lib/pose/reference-pose-usage.ts | — |
| `people` | lib/pose/reference-pose-usage.ts | — |
| `duration_ms` | lib/pose/reference-pose-usage.ts | — |
| `observe_request_id` | — | — |
| `observe_input_tokens` | — | — |
| `observe_cached_tokens` | — | — |
| `observe_output_tokens` | — | — |
| `observe_reasoning_tokens` | — | — |
| `estimate_request_id` | — | — |
| `estimate_input_tokens` | — | — |
| `estimate_cached_tokens` | — | — |
| `estimate_output_tokens` | — | — |
| `estimate_reasoning_tokens` | — | — |
| `created_at` | — | — |

## `creator_profiles`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `user_id` | `ensure_creator_profiles`, api/profile | `delete_account_v2`, `ensure_creator_profiles`, `find_payapp_orders`, `payapp_order_detail`, api/profile/avatar, lib/server/creators.ts |
| `public_id` | `ensure_creator_profiles`, api/profile | `delete_account_v2`, `ensure_creator_profiles`, `new_creator_public_id`, lib/server/creators.ts, lib/server/public-images.ts |
| `nickname` | api/profile | `delete_account_v2`, `ensure_creator_profiles`, `find_payapp_orders`, `payapp_order_detail`, lib/server/creators.ts |
| `avatar_path` | api/profile/avatar | `delete_account_v2`, `ensure_creator_profiles`, api/profile/avatar, api/profile, lib/server/creators.ts, lib/server/public-images.ts |
| `created_at` | — | `delete_account_v2`, `find_payapp_orders`, `payapp_order_detail` |
| `updated_at` | — | — |

## `visual_rag_curated_assets`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `id` | — | — |
| `r2_key` | — | — |
| `enabled` | — | — |

## `visual_embeddings`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `id` | — | `reconcile_visual_result_embeddings`, `store_visual_index_result` |
| `source_kind` | `store_visual_index_result` | `match_visual_embeddings_owner`, `match_visual_embeddings_shared`, `reconcile_visual_result_embeddings`, `store_visual_index_result`, lib/rag/index-job.ts |
| `source_id` | `store_visual_index_result` | `match_visual_embeddings_owner`, `match_visual_embeddings_shared`, `reconcile_visual_result_embeddings`, `store_visual_index_result`, lib/rag/index-job.ts |
| `source_path` | `store_visual_index_result` | `match_visual_embeddings_owner`, `match_visual_embeddings_shared`, `reconcile_visual_result_embeddings`, `store_visual_index_result`, lib/rag/index-job.ts |
| `owner_id` | `store_visual_index_result` | `match_visual_embeddings_owner`, `match_visual_embeddings_shared`, `reconcile_visual_result_embeddings`, `store_visual_index_result`, lib/rag/index-job.ts |
| `corpus` | `reconcile_visual_result_embeddings`, `store_visual_index_result` | `match_visual_embeddings_owner`, `match_visual_embeddings_shared`, `reconcile_visual_result_embeddings`, `store_visual_index_result` |
| `visibility` | `reconcile_visual_result_embeddings`, `store_visual_index_result` | `match_visual_embeddings_owner`, `match_visual_embeddings_shared`, `reconcile_visual_result_embeddings`, `store_visual_index_result` |
| `analysis_version` | `store_visual_index_result` | `match_visual_embeddings_owner`, `match_visual_embeddings_shared`, `reconcile_visual_result_embeddings`, `store_visual_index_result`, lib/rag/index-job.ts |
| `analysis_json` | `store_visual_index_result` | `match_visual_embeddings_owner`, `match_visual_embeddings_shared`, `store_visual_index_result` |
| `embedding_model` | `store_visual_index_result` | `match_visual_embeddings_owner`, `match_visual_embeddings_shared`, `reconcile_visual_result_embeddings`, `store_visual_index_result`, lib/rag/index-job.ts |
| `embedding` | `store_visual_index_result` | `match_visual_embeddings_owner`, `match_visual_embeddings_shared`, `store_visual_index_result` |
| `created_at` | — | — |

## `account_object_cleanup`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `id` | — | `delete_account_v2` |
| `bucket` | `delete_account_v2` | `delete_account_v2` |
| `object_path` | `delete_account_v2` | `delete_account_v2` |
| `is_folder` | `delete_account_v2` | `delete_account_v2` |
| `run_after` | `delete_account_v2` | — |

## `image_object_map`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `id` | — | `private_image_source`, `publish_image_object`, `store_visual_index_result`, lib/storage/images.ts |
| `source_bucket` | `publish_image_object`, `tombstone_image_objects` | `private_image_source`, `publish_image_object`, `store_visual_index_result`, `tombstone_image_objects`, lib/storage/images.ts |
| `source_path` | `publish_image_object`, `tombstone_image_objects` | `private_image_source`, `publish_image_object`, `store_visual_index_result`, `tombstone_image_objects`, lib/storage/images.ts |
| `r2_key` | `publish_image_object`, lib/storage/images.ts | `publish_image_object`, `store_visual_index_result`, `tombstone_image_objects`, lib/storage/images.ts |
| `content_type` | `publish_image_object` | — |
| `byte_size` | `publish_image_object` | lib/storage/images.ts |
| `sha256` | `publish_image_object` | lib/storage/images.ts |
| `source_version` | `publish_image_object` | — |
| `copy_state` | `publish_image_object`, `tombstone_image_objects` | `private_image_source`, `publish_image_object`, `store_visual_index_result`, `tombstone_image_objects`, lib/storage/images.ts |
| `verified_at` | `publish_image_object` | — |

## `ai_call_events`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `id` | — | `set_generation_feedback`, admin/ai-usage 화면, lib/rag/index-job.ts, lib/rag/pose-example-index.ts, lib/server/ai-call-tracking.ts |
| `trace_id` | — | `set_generation_feedback` |
| `generation_id` | — | `set_generation_feedback` |
| `operation` | — | `ai_call_usage_summary`, `set_generation_feedback` |
| `provider` | — | `ai_call_usage_summary` |
| `model` | — | `ai_call_usage_summary` |
| `status` | — | `ai_call_usage_summary`, `set_generation_feedback` |
| `occurred_at` | — | `ai_call_usage_summary`, `set_generation_feedback`, admin/ai-usage 화면 |
| `duration_ms` | — | — |
| `provider_request_id` | — | — |
| `input_tokens` | — | `ai_call_usage_summary` |
| `output_tokens` | — | `ai_call_usage_summary` |
| `cached_input_tokens` | — | `ai_call_usage_summary` |
| `cache_write_input_tokens` | — | `ai_call_usage_summary` |
| `reasoning_tokens` | — | `ai_call_usage_summary` |
| `input_text_tokens` | — | `ai_call_usage_summary` |
| `input_image_tokens` | — | `ai_call_usage_summary` |
| `output_text_tokens` | — | `ai_call_usage_summary` |
| `output_image_tokens` | — | `ai_call_usage_summary` |
| `total_tokens` | — | `ai_call_usage_summary` |
| `cost_usd` | — | `ai_call_usage_summary` |
| `rate_version` | — | — |
| `input_meta` | — | `set_generation_feedback` |
| `output_meta` | — | — |
| `error_code` | — | — |

## `visual_index_jobs`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `id` | — | `claim_visual_index_job`, `finish_visual_index_job`, `record_visual_index_job`, `store_visual_index_result`, `take_visual_index_dispatch`, lib/rag/index-job.ts |
| `generation_id` | `record_visual_index_job` | `claim_visual_index_job`, `record_visual_index_job`, `store_visual_index_result` |
| `source_kind` | — | `record_visual_index_job`, `store_visual_index_result` |
| `analysis_version` | `record_visual_index_job` | `record_visual_index_job`, `store_visual_index_result`, lib/rag/index-job.ts |
| `embedding_model` | `record_visual_index_job` | `record_visual_index_job`, `store_visual_index_result`, lib/rag/index-job.ts |
| `status` | `claim_visual_index_job`, `finish_visual_index_job`, `store_visual_index_result` | `claim_visual_index_job`, `finish_visual_index_job`, `store_visual_index_result`, `take_visual_index_dispatch`, `visual_index_job_summary` |
| `attempts` | `claim_visual_index_job` | `claim_visual_index_job`, `finish_visual_index_job`, `visual_index_job_summary` |
| `lease_token` | `claim_visual_index_job`, `finish_visual_index_job`, `store_visual_index_result` | `finish_visual_index_job`, `store_visual_index_result` |
| `lease_expires_at` | `claim_visual_index_job`, `finish_visual_index_job`, `store_visual_index_result` | `claim_visual_index_job`, `take_visual_index_dispatch` |
| `next_attempt_at` | `finish_visual_index_job` | `claim_visual_index_job`, `finish_visual_index_job`, `take_visual_index_dispatch` |
| `published_at` | `finish_visual_index_job`, `store_visual_index_result`, `take_visual_index_dispatch` | `take_visual_index_dispatch` |
| `last_error` | `claim_visual_index_job`, `finish_visual_index_job`, `store_visual_index_result` | `claim_visual_index_job`, `visual_index_job_summary` |
| `source_revision` | `store_visual_index_result` | — |
| `created_at` | — | `take_visual_index_dispatch`, `visual_index_job_summary` |
| `updated_at` | `claim_visual_index_job`, `finish_visual_index_job`, `store_visual_index_result`, `take_visual_index_dispatch` | — |
| `completed_at` | `claim_visual_index_job`, `finish_visual_index_job`, `store_visual_index_result` | — |

## `visual_index_daily_usage`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `day` | `claim_visual_index_job` | `claim_visual_index_job`, `take_visual_index_dispatch` |
| `claims` | `claim_visual_index_job` | `claim_visual_index_job`, `take_visual_index_dispatch` |

## `pose_examples`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `id` | — | `match_pose_examples`, `store_pose_examples` |
| `source_kind` | `store_pose_example_seed`, `store_pose_examples` | `disable_pose_example_seeds`, `match_pose_examples`, `store_pose_example_seed`, `store_pose_examples`, lib/rag/pose-example-index.ts |
| `seed_key` | `store_pose_example_seed` | `disable_pose_example_seeds`, `match_pose_examples`, `store_pose_example_seed` |
| `generation_id` | `store_pose_examples` | `match_pose_examples`, `store_pose_examples`, lib/rag/pose-example-index.ts |
| `figure_index` | `store_pose_examples` | `store_pose_examples`, lib/rag/pose-example-index.ts |
| `owner_id` | `store_pose_examples` | `match_pose_examples`, `store_pose_examples`, lib/rag/pose-example-index.ts |
| `enabled` | `disable_pose_example_seeds` | `disable_pose_example_seeds`, `match_pose_examples`, `store_pose_example_seed`, `store_pose_examples`, lib/rag/pose-example-index.ts |
| `rig_version` | `store_pose_example_seed`, `store_pose_examples` | `match_pose_examples`, `store_pose_example_seed`, `store_pose_examples` |
| `pose_contract` | `store_pose_example_seed`, `store_pose_examples` | `match_pose_examples`, `store_pose_example_seed`, `store_pose_examples` |
| `summary_version` | `store_pose_example_seed`, `store_pose_examples` | `disable_pose_example_seeds`, `match_pose_examples`, `store_pose_example_seed`, `store_pose_examples`, lib/rag/pose-example-index.ts |
| `summary` | `store_pose_example_seed`, `store_pose_examples` | `store_pose_example_seed`, `store_pose_examples` |
| `pose_signature` | `store_pose_example_seed`, `store_pose_examples` | `store_pose_example_seed`, `store_pose_examples`, lib/rag/pose-example-index.ts |
| `pose_json` | `store_pose_example_seed`, `store_pose_examples` | `match_pose_examples`, `store_pose_example_seed`, `store_pose_examples` |
| `embedding_model` | `store_pose_example_seed`, `store_pose_examples` | `disable_pose_example_seeds`, `match_pose_examples`, `store_pose_example_seed`, `store_pose_examples`, lib/rag/pose-example-index.ts |
| `embedding` | `store_pose_example_seed`, `store_pose_examples` | `match_pose_examples`, `store_pose_example_seed`, `store_pose_examples` |
| `created_at` | — | — |
| `updated_at` | `disable_pose_example_seeds` | `store_pose_example_seed`, `store_pose_examples` |

## `pose_example_jobs`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `id` | — | `claim_pose_example_job`, `finish_pose_example_job`, `record_pose_example_job`, `store_pose_examples`, `take_pose_example_dispatch`, lib/rag/pose-example-index.ts |
| `generation_id` | `record_pose_example_job` | `claim_pose_example_job`, `record_pose_example_job`, `store_pose_examples` |
| `summary_version` | `record_pose_example_job` | `record_pose_example_job`, `store_pose_examples`, lib/rag/pose-example-index.ts |
| `embedding_model` | `record_pose_example_job` | `record_pose_example_job`, `store_pose_examples`, lib/rag/pose-example-index.ts |
| `status` | `claim_pose_example_job`, `finish_pose_example_job`, `store_pose_examples` | `claim_pose_example_job`, `finish_pose_example_job`, `pose_example_job_summary`, `store_pose_examples`, `take_pose_example_dispatch` |
| `attempts` | `claim_pose_example_job` | `claim_pose_example_job`, `finish_pose_example_job`, `pose_example_job_summary` |
| `lease_token` | `claim_pose_example_job`, `finish_pose_example_job`, `store_pose_examples` | `finish_pose_example_job`, `store_pose_examples` |
| `lease_expires_at` | `claim_pose_example_job`, `finish_pose_example_job`, `store_pose_examples` | `claim_pose_example_job`, `take_pose_example_dispatch` |
| `next_attempt_at` | `finish_pose_example_job` | `claim_pose_example_job`, `finish_pose_example_job`, `take_pose_example_dispatch` |
| `published_at` | `finish_pose_example_job`, `store_pose_examples`, `take_pose_example_dispatch` | `take_pose_example_dispatch` |
| `last_error` | `claim_pose_example_job`, `finish_pose_example_job`, `store_pose_examples` | `claim_pose_example_job`, `pose_example_job_summary` |
| `created_at` | — | `pose_example_job_summary`, `take_pose_example_dispatch` |
| `updated_at` | `claim_pose_example_job`, `finish_pose_example_job`, `store_pose_examples`, `take_pose_example_dispatch` | `store_pose_examples` |
| `completed_at` | `claim_pose_example_job`, `finish_pose_example_job`, `store_pose_examples` | — |

## `pose_example_daily_usage`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `day` | `claim_pose_example_job` | `claim_pose_example_job`, `take_pose_example_dispatch` |
| `claims` | `claim_pose_example_job` | `claim_pose_example_job`, `take_pose_example_dispatch` |

## `result_feedback`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `id` | — | `create_photo_pose_feedback`, `record_generation_rag`, `set_generation_feedback`, `set_photo_pose_feedback` |
| `owner` | `create_photo_pose_feedback`, `record_generation_rag`, `set_generation_feedback` | `get_generation_feedback`, `record_generation_rag`, `set_generation_feedback`, `set_photo_pose_feedback` |
| `target` | `create_photo_pose_feedback`, `record_generation_rag`, `set_generation_feedback` | `result_feedback_summary`, `set_photo_pose_feedback` |
| `generation_id` | `record_generation_rag`, `set_generation_feedback` | `get_generation_feedback`, `record_generation_rag`, `set_generation_feedback` |
| `rag_source` | `create_photo_pose_feedback`, `record_generation_rag`, `set_generation_feedback` | `record_generation_rag` |
| `rag_enabled` | `create_photo_pose_feedback`, `record_generation_rag` | `record_generation_rag`, `result_feedback_summary` |
| `rag_used` | `create_photo_pose_feedback`, `record_generation_rag`, `set_generation_feedback` | `record_generation_rag`, `result_feedback_summary` |
| `rag_outcome` | `create_photo_pose_feedback`, `record_generation_rag` | `record_generation_rag` |
| `analysis_examples` | `record_generation_rag`, `set_generation_feedback` | `record_generation_rag` |
| `reference_image` | `record_generation_rag`, `set_generation_feedback` | `record_generation_rag` |
| `pose_examples` | `create_photo_pose_feedback` | — |
| `rating` | `set_generation_feedback`, `set_photo_pose_feedback` | `get_generation_feedback`, `result_feedback_summary` |
| `rated_at` | `set_generation_feedback`, `set_photo_pose_feedback` | — |
| `created_at` | — | `result_feedback_summary` |

## `job_delivery_failures`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `message_id` | `record_generation_delivery_failure` | `record_generation_delivery_failure` |
| `outbox_id` | `record_generation_delivery_failure` | `generation_delivery_audit` |
| `dlq_id` | `record_generation_delivery_failure` | — |
| `seen_count` | — | `record_generation_delivery_failure` |
| `first_seen_at` | — | — |
| `last_seen_at` | — | `record_generation_delivery_failure` |

## `withdrawn_accounts`

행을 직접 지우는 곳: `purge_withdrawn_account`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `user_id` | `delete_account_v2` | `delete_account_v2`, `find_payapp_orders`, `payapp_order_detail`, `purge_withdrawn_account` |
| `public_id` | `delete_account_v2` | `delete_account_v2` |
| `nickname` | `delete_account_v2` | `delete_account_v2`, `find_payapp_orders`, `payapp_order_detail` |
| `profile_created_at` | `delete_account_v2` | — |
| `plan_id` | `delete_account_v2` | `delete_account_v2` |
| `plan_period_end` | `delete_account_v2` | — |
| `paid_balance` | `delete_account_v2` | — |
| `withdrawn_at` | — | — |

## `withdrawn_generations`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `id` | `delete_account_v2` | `delete_account_v2` |
| `user_id` | `delete_account_v2` | `delete_account_v2` |
| `kind` | `delete_account_v2` | `delete_account_v2` |
| `status` | `delete_account_v2` | `delete_account_v2` |
| `provider` | `delete_account_v2` | `delete_account_v2` |
| `model` | `delete_account_v2` | `delete_account_v2` |
| `created_at` | `delete_account_v2` | `delete_account_v2` |

## `payapp_notices`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `id` | — | `payapp_order_detail` |
| `order_id` | `record_payapp_notice` | `begin_payapp_reopen`, `find_payapp_orders`, `payapp_order_detail`, `record_payapp_notice` |
| `mul_no` | `record_payapp_notice` | `begin_payapp_reopen`, `find_payapp_orders`, `payapp_order_detail`, `record_payapp_notice` |
| `orig_mul_no` | `record_payapp_notice` | `find_payapp_orders`, `payapp_order_detail` |
| `pay_state` | `record_payapp_notice` | `begin_payapp_reopen`, `payapp_order_detail`, `record_payapp_notice` |
| `price` | `record_payapp_notice` | `payapp_order_detail`, `record_payapp_notice` |
| `outcome` | `record_payapp_notice` | `begin_payapp_reopen`, `payapp_order_detail`, `record_payapp_notice` |
| `times` | — | `payapp_order_detail`, `record_payapp_notice` |
| `created_at` | — | `find_payapp_orders`, `payapp_order_detail` |
| `last_at` | — | `record_payapp_notice` |

## `pose_collections`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `id` | api/collections | api/collections, api/saved-poses |
| `owner` | api/collections | api/collections, api/saved-poses |
| `name` | api/collections | api/collections, api/saved-poses |
| `created_at` | — | api/collections, api/saved-poses |

## `saved_poses`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `id` | api/saved-poses | `creator_works`, `creator_works_page_v2`, `delete_account_v2`, `image_owner_can_read`, `match_pose_examples`, `popular_by_likes`, api/compositions/popular, api/saved-poses/[id]/like, api/saved-poses/[id]/public, api/saved-poses/[id], api/saved-poses, lib/server/feed.ts, lib/server/public-images.ts |
| `owner` | api/saved-poses | `creator_works`, `creator_works_page_v2`, `delete_account_v2`, `image_owner_can_read`, `match_pose_examples`, api/saved-poses/[id], api/saved-poses, lib/server/feed.ts, lib/server/public-images.ts |
| `name` | api/saved-poses | `creator_works`, `creator_works_page_v2`, api/compositions/popular, lib/server/feed.ts |
| `scope` | api/saved-poses | `creator_works`, `creator_works_page_v2`, api/compositions/popular, lib/server/feed.ts |
| `data` | api/saved-poses | `creator_works`, `creator_works_page_v2`, api/compositions/popular, lib/server/feed.ts, lib/server/public-images.ts |
| `tags` | api/saved-poses | `creator_works`, `creator_works_page_v2`, lib/server/feed.ts |
| `collection_id` | api/saved-poses | lib/server/feed.ts |
| `thumb_path` | api/saved-poses | `creator_works`, `creator_works_page_v2`, `delete_account_v2`, `image_owner_can_read`, api/compositions/popular, lib/server/feed.ts, lib/server/public-images.ts |
| `visibility` | `unlink_saved_pose_result`, api/saved-poses | `creator_works`, `creator_works_page_v2`, `match_pose_examples`, `popular_by_likes`, api/compositions/popular, api/saved-poses/[id]/like, api/saved-poses/[id]/public, lib/server/feed.ts, lib/server/public-images.ts |
| `result_generation_id` | `unlink_saved_pose_result`, api/saved-poses | `creator_works`, `creator_works_page_v2`, `match_pose_examples`, `saved_pose_result_is_own`, lib/server/feed.ts, lib/server/public-images.ts |
| `created_at` | — | `creator_works`, `creator_works_page_v2`, `delete_account_v2`, `popular_by_likes`, api/saved-poses, lib/server/feed.ts |
| `updated_at` | `unlink_saved_pose_result` | — |
| `deleted_at` | api/saved-poses/[id] | `creator_works`, `creator_works_page_v2`, `image_owner_can_read`, `match_pose_examples`, `popular_by_likes`, api/compositions/popular, api/saved-poses/[id]/like, api/saved-poses/[id]/public, api/saved-poses, lib/server/feed.ts, lib/server/public-images.ts |
| `description` | api/saved-poses | `creator_works`, `creator_works_page_v2`, lib/server/feed.ts |

## `composition_uses`

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `id` | — | `creator_works`, `creator_works_page_v2`, api/compositions/use, lib/server/feed.ts |
| `composition_key` | api/compositions/use | `creator_works`, `creator_works_page_v2`, api/compositions/counts, api/compositions/use, lib/server/feed.ts |
| `user_id` | api/compositions/use | — |
| `visitor_hash` | api/compositions/use | — |
| `created_at` | — | `creator_works`, `creator_works_page_v2`, api/compositions/counts, api/compositions/use, lib/server/feed.ts |

## `composition_likes`

행을 직접 지우는 곳: api/saved-poses/[id]/like

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `saved_pose_id` | api/saved-poses/[id]/like | `creator_works`, `creator_works_page_v2`, `popular_by_likes`, api/feed, api/saved-poses/[id]/like, lib/server/feed.ts |
| `user_id` | api/saved-poses/[id]/like | api/feed, api/saved-poses/[id]/like, lib/server/feed.ts |
| `created_at` | — | `creator_works`, `creator_works_page_v2`, `popular_by_likes` |

## `generation_likes`

행을 직접 지우는 곳: api/generations/[id]/like

| 변수 | 쓰는 곳 | 읽는 곳 |
| --- | --- | --- |
| `generation_id` | api/generations/[id]/like | `creator_works`, `creator_works_page_v2`, `popular_by_likes`, api/feed, api/generations/[id]/like, lib/server/feed.ts |
| `user_id` | api/generations/[id]/like | api/feed, api/generations/[id]/like, lib/server/feed.ts |
| `created_at` | — | `creator_works`, `creator_works_page_v2`, `popular_by_likes` |
