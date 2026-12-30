---
title: "Things to know when running Elastic Beanstalk in a VPC"
description: "VPC, DNS, subnet and security group settings to check when an Elastic Beanstalk environment in a custom VPC cannot reach the internet."
createdAt: 2022-12-24T20:49:42.720Z
updatedAt: 2022-12-24T21:00:07.477Z
tags: ["elasticbeanstalk","elasticip","vpc","aws","english"]
---

- [VPC 환경에서 Elastic Beanstalk 을 사용해야할 때 알아둬야할 것들](/en/dev/AWS/Things-to-know-when-using-Elastic-Beanstalk-in-a-VPC-environment): **Korean** version of this document is available

> [!NOTE]
> Creating a Custom VPC while building a project in AWS\
> However, I had trouble connecting to the external Internet while building the ElasticBeanstalk environment in VPC.\
> Organized the VPC settings to be checked in relation to it\
> (The cases below assume that EC2 is in a public subnet without Load Balancer)

## ElasticBeanstalk

### Configuration - Network

- instance - assign a public IP address ✅

## VPCs

### VPC settings

#### DNS Settings

- Enable DNS checking ✅
- Enable DNS hostname ✅

### Subnet settings

> [!NOTE]
> The configuration below refers to the setting in which all cases communicate only through Internet <-> Public Subnet <-> Private Subnet.

<img src="/files/aws-vpc-subnets.png" alt="Things to know when using Elastic Beanstalk in a VPC environment: Subnet settings" width="700">

#### For Public Subnets

- **Routing Table** (Routing Table)
   - Check if the CIDR of the subnet parent VPC is registered
   - Check if `0.0.0.0/0` is registered as an internet gateway
- **Network ACL** (Network ACL)
   - Make sure all traffic (type) is registered as `0.0.0.0/0` (source) `Allow`
  
##### Add Public Subnet 🔥🔥

> When creating a VPC, even if it is created as a public subnet, the settings below are not set as default values.\
> As a result, when a new EC2 instance is created in ElasticBeanstalk, public IP allocation does not occur, causing EC2 to fail to communicate with ElasticBeanstalk.
>

> [!CAUTION]
> **The EC2 instances failed to communicate with AWS Elastic Beanstalk**, either because of configuration problems with the VPC or a failed EC2 instance. Check your VPC configuration and try launching the environment again.

>
> This issue takes the most time 😡\
> If you check **Auto-assigned IP setting** below, Public IP <small>(Elastic IP)</small> is normally assigned to the instance when EC2 instance is created in ElasticBeanstalk.

- Automatically assigned IP settings
   - Enable automatic assignment of public IPv4 addresses ✅

#### For Private Subnets

> [!NOTE]
> Private Subnet communicates only with Public Subnet without connecting to the external Internet.\
> If NAT is set, private subnet resources can be accessed from the outside if necessary, but this is not set. (NAT is very expensive)
> > If you create a load balancer in a public subnet and EC2 in a private subnet, EC2 can access AWS services by using the endpoint function of the VPC. See [here](/en/dev/AWS/VPC-endpoint-settings-when-running-ElasticBeanstalk-EC2-instances-in-a-private-subnet)

- **Routing Table** (Routing Table)
   - Check if the CIDR of the subnet parent VPC is registered
   - (If you need access to specific AWS resources such as S3) Check if a VPC endpoint (vpce) is set up
  
> **Maintenance Tricks**
> - If you connect a specific IP to the Internet gateway when setting up the routing table and set a public IP on an instance such as EC2, you can access resources in the private subnet only with the specific IP.
  
- **Network ACL** (Network ACL)
   - Make sure all traffic (type) is registered as `0.0.0.0/0` (source) `Allow`

### Security Group Settings

> [!NOTE]
> Configure them appropriately according to the AWS resources you use. I configured a Security Group for EC2 and RDS only.\
> Inbound rules are configured differently depending on the ports used by AWS resources, and all outbound rules are the same, allowing all TCP traffic `0.0.0.0/0`.

- `ec2-sg` inbound (webserver only)
   - Allow 32 PORT (HTTP) as `0.0.0.0/0`
   - Allow 443 PORT (HTTPS) as `0.0.0.0/0`
- `rds-sg` inbound (database only)
   - Allow `ec2-sg` 3306 PORT (for MySQL/MariaDB)

> **Maintenance Tricks**
> - As in the routing table, you can set to allow all traffic with a subnetmask of 32 only from a specific IP.

---

## References

- [VPC-endpoint-settings-when-running-ElasticBeanstalk-EC2-instances-in-a-private-subnet](/en/dev/AWS/VPC-endpoint-settings-when-running-ElasticBeanstalk-EC2-instances-in-a-private-subnet): WIKI.YOWU.DEV
- [Elastic Beanstalk – In a VPC](https://notes.webutvikling.org/elastic-beanstalk-in-a-vpc/): notes.webutvikling.org
- [The EC2 instances failed to communicate with AWS Elastic Beanstalk, either because of configuration problems with the VPC or a failed EC2 instance. Check your VPC configuration and try launching the environment again.](https://www.reddit.com/r/aws/comments/3edgsp/the_ec2_instances_failed_to_communicate_with_aws/): reddit.com
- [How do I troubleshoot errors that occur when Amazon EC2 instances fail to communicate with Elastic Beanstalk?](https://aws.amazon.com/en/premiumsupport/knowledge-center/elastic-beanstalk-instance-failure/): AWS Documetation
- [NAT gateways are too expensive](https://www.reddit.com/r/aws/comments/w3zrwz/nat_gateways_are_too_expensive/): Reddit
