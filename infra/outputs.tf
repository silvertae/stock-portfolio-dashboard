output "artifact_registry_repository" {
  description = "Docker push target repository입니다."
  value       = google_artifact_registry_repository.proxy.name
}

output "artifact_registry_location" {
  description = "Docker registry location입니다."
  value       = google_artifact_registry_repository.proxy.location
}

output "cloud_run_service_url" {
  description = "공개 Cloud Run URL입니다. /api/*는 애플리케이션의 Firebase 인증으로 보호됩니다."
  value       = google_cloud_run_v2_service.proxy.uri
}

output "static_egress_ip" {
  description = "Toss Securities 허용 IP에 등록할 Cloud NAT 고정 외부 IP입니다."
  value       = google_compute_address.egress.address
}
