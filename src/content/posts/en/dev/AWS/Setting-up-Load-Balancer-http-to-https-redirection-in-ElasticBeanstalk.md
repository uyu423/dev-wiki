---
title: "Redirecting HTTP to HTTPS in Elastic Beanstalk"
description: "The Elastic Beanstalk configuration has no redirect option, so you edit the port 80 listener of the EC2 load balancer by hand."
createdAt: 2022-12-24T21:04:21.403Z
updatedAt: 2026-02-17T10:12:04.271Z
tags: ["elasticbeanstalk","aws","ec2"]
---

- [ElasticBeanstalk에서 Load Balancer http to https 리다이렉션 설정하기](/ko/dev/AWS/Setting-up-Load-Balancer-http-to-https-redirection-in-ElasticBeanstalk): **Korean** version of this document is available

> Assume that you are using an Application Load Balancer.

## You can't do that in ElasticBeanstalk configuration.

<img src="/files/elb-https-redirect-1.webp" alt="Setting up Load Balancer http to https redirection in ElasticBeanstalk: You can't do that in ElasticBeanstalk configuration." width="800">

- In the load balancer settings of the ElasticBeanstalk configuration, there is no http -> https redirection setting even if you wash your eyes and look for it.

> [!NOTE]
> But let's set the port 80 and 443 here

## The solution is to manually configure EC2 - Load Balancer.

- Go to `EC2 - Load Balancer` and find the load balancer being used in the ElasticBeanstalk environment you want to configure.
- Move to the 'Listener' item of the found load balancer.
- 80 Change the port listener setting.
- Remove the `Forward` setting set as the default value, and set `Redirect` as a new one.
- You can set it as below.

<img src="/files/elb-https-redirect-2.webp" alt="Setting up Load Balancer http to https redirection in ElasticBeanstalk: The solution is to manually configure EC2 - Load Balancer." width="600">

---

- I don't know what ElasticBeanstalk doesn't have http -> https Redirect settings :(
