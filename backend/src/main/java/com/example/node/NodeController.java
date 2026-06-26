package com.example.node;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class NodeController {

    @Value("${node.name}")
    private String nodeName;

    @Value("${node.response}")
    private String nodeResponse;

    @GetMapping(value = {"/", "/api"}, produces = MediaType.TEXT_PLAIN_VALUE + ";charset=UTF-8")
    public ResponseEntity<String> root(
            @org.springframework.web.bind.annotation.RequestParam(value = "delay", required = false) Integer delay,
            @org.springframework.web.bind.annotation.RequestParam(value = "err", required = false) Integer err) {

        if (delay != null && delay > 0) {
            try {
                Thread.sleep(delay);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }

        if (err != null && err >= 400 && err < 600) {
            return ResponseEntity.status(err)
                    .header("X-Node", nodeName)
                    .body("Simulated error: " + err);
        }

        return ResponseEntity.ok()
                .header("X-Node", nodeName)
                .body(nodeResponse);
    }

    @GetMapping(value = "/health", produces = MediaType.TEXT_PLAIN_VALUE)
    public String health() {
        return "ok";
    }
}
