variable "project_id" {
  description = "Firebase와 공유하는 GCP 프로젝트 ID입니다."
  type        = string

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{4,28}[a-z0-9]$", var.project_id))
    error_message = "project_id must be a valid GCP project ID."
  }
}

variable "region" {
  description = "Cloud Run, Artifact Registry, VPC subnet, Cloud NAT 리전입니다."
  type        = string
  default     = "asia-northeast3"
}

variable "allowed_origins" {
  description = "프록시 API를 호출할 정확한 웹 origin 목록입니다. 운영 HTTPS origin과 필요한 경우 http://localhost:5173만 허용합니다."
  type        = list(string)

  validation {
    condition = alltrue([
      for origin in var.allowed_origins : origin == "http://localhost:5173" || can(regex("^https://[^/]+$", origin))
    ])
    error_message = "allowed_origins must contain exact HTTPS origins or http://localhost:5173, without paths."
  }
}

variable "image" {
  description = "Artifact Registry에 push한 proxy 컨테이너 이미지 URL입니다."
  type        = string

  validation {
    condition     = length(trimspace(var.image)) > 0
    error_message = "image must be supplied after pushing the proxy container."
  }
}

variable "subnet_cidr" {
  description = "Direct VPC egress용 Cloud Run subnet CIDR입니다. Cloud Run 예약을 위해 /26 이상이어야 합니다."
  type        = string
  default     = "10.24.0.0/26"
}

variable "service_name" {
  description = "Cloud Run proxy service name입니다."
  type        = string
  default     = "stock-portfolio-proxy"
}
