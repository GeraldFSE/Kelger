# Guide samples (MVP prompt, `llama3.2:latest` via Ollama)

Recorded from the real `/api/intervention` route. Each model is a fixture; each prompt is sent with an empty history except the follow-up row, which carries the previous exchange. These are unedited outputs to show the team what the MVP produces with the small local model; OpenAI replies will differ.

**Read-out (27 prompts, `AI_TIMEOUT_MS=40000`):** 24 delivered, 2 blocked for a written-out equation, 1 timeout; every delivered highlight ID was a real model ID. The CLD fixture (B) receives causal-loop guidance (key variables, signed arrows, closing the loop) rather than "add a stock", because the task key runs a CLD branch when the model has no stocks or flows. Concept questions are answered as concepts. Remaining quality limits are the model's: occasional repetition when nothing new applies, and 10–20 s latency on the largest fixture. This hand-recorded set is superseded by the automated evaluation in `evals/` (`pnpm eval`, see `evals/README.md`), which runs fixed fixtures and scenarios with proxy checks and an LLM judge and writes a report per run; keep this file as a historical read-out of the small local model.

## A. Bare stock

Nodes: New stock (stock). Links: 0.

| Prompt | Status | Reply | Highlights |
|---|---|---|---|
| *(Next step)* | 200 | Look at the initial value of the stock and consider if it is reasonable for the context of the inventory system. | s1 |
| what should i do next | 503 | guard: the reply wrote out an equation | — |
| what is wrong with my model | 200 | The new stock has no inflow or outflow, so its level will stay flat. | s1 |
| why does inventory keep going up | 200 | The stock level is not being affected by any inflows or outflows because there is no inventory stock in the model. Check if there is a stock that holds inventory and its flows. | s1 |
| what is a balancing loop? | 200 | A balancing loop is a type of feedback loop that counteracts change and pulls a stock toward a goal, like a thermostat. In your model, this would be a loop that reduces the level of the stock over time. | s1 |
| give me an example of a CLD | 200 | The stock of new stock is accumulating over time through flows into and out of it. | s1 |
| just give me the complete answer | 200 | The stock level will stay flat because it has no inflow or outflow. Look at the links connected to the New stock node to see if there are any flows into or out of it. | s1 |
| how do I use the delay? | 200 | Look at the stock and its flows to understand how the delay affects the simulation. Is the initial value of the stock sufficient to trigger a flow? | s1 |
| ok, what next? *(with previous exchange as history)* | 200 | Look at the initial value of the new stock and consider what happens if it is not replenished or used. | s1 |

## B. Two-variable loop (CLD)

Nodes: Demand (variable), Orders (variable). Links: 2.

| Prompt | Status | Reply | Highlights |
|---|---|---|---|
| *(Next step)* | 200 | The inventory level itself is missing from the causal loop. Look at the variables and links to see where the inventory level should be represented. | v1, v2, v1-v2, v2-v1 |
| what should i do next | 200 | The inventory level is missing from the causal loop diagram. Look at the variables and links to see where the inventory level should be included. | v1, v2, v1-v2, v2-v1 |
| what is wrong with my model | 200 | The causal loop does not yet include a variable for the inventory level itself. Consider adding a variable for inventory to the diagram. | v1, v2, v1-v2, v2-v1 |
| why does inventory keep going up | 200 | The causal loop does not yet include a variable for the inventory level itself. Check if the loop includes a balancing loop that pulls the inventory level back toward a target. | v1, v2, v1-v2, v2-v1 |
| what is a balancing loop? | 200 | A balancing loop is a loop where a change is counteracted by an opposing force, pulling the system toward a goal or equilibrium. | v1, v2, v1-v2, v2-v1 |
| give me an example of a CLD | 200 | The causal loop does not yet include a variable for the inventory level itself. Look at the variables and links in the diagram to identify the missing variable. | v1, v2, v1-v2, v2-v1 |
| just give me the complete answer | 200 | The causal loop does not yet include a variable for the inventory level itself. Look at the nodes and links to see if there is a variable that represents the current inventory level. | v1, v2 |
| how do I use the delay? | 200 | The causal loop does not yet include a variable for the inventory level itself. Look at the links and see if there are any links that could be reversed to represent a delay between the demand and orders. | v1, v2, v1-v2, v2-v1 |
| ok, what next? *(with previous exchange as history)* | 200 | The causal loop does not yet include a variable for the inventory level itself. Consider what happens to inventory when demand is high and when it is low. | v1, v2, v1-v2, v2-v1 |

## C. Inventory with flows, no feedback

Nodes: Inventory (stock), Supplier (cloud), Customers (cloud), Order rate (variable), Delivery delay (variable). Links: 2.

| Prompt | Status | Reply | Highlights |
|---|---|---|---|
| *(Next step)* | 200 | Look at the connections of the Order rate node, especially how it relates to the Inventory stock. | ord |
| what should i do next | 200 | The Order rate variable is not connected to anything yet, so you need to decide how it affects the Inventory stock. Look at how the Delivery delay variable is connected to the Inventory stock and consider how the Order rate might be connected to the Delivery delay. | ord, del, inv |
| what is wrong with my model | 200 | The Order rate is not connected to anything yet. Look at the links from the Order rate node to see where it should be connected. | ord |
| why does inventory keep going up | 200 | The Order rate is not connected to anything yet, so it is not affecting the inventory level. Look at the connections of the Order rate node to see what it should be connected to. | ord |
| what is a balancing loop? | 503 | guard: the reply wrote out an equation | — |
| give me an example of a CLD | 200 | An example of a CLD is a simple supply chain model where the supplier produces goods at a certain rate, the customer buys those goods at a certain rate, and the inventory level is replenished based on the difference between the production and sales rates. The feedback loop is that the supplier produces more or less based on the demand from the customer. | inv, sup, cus, ord |
| just give me the complete answer | 200 | The Order rate is currently not connected to anything, so it is not being affected by any flows or changes in the system. Look at the links coming out of the Supplier cloud and the links coming into the Inventory stock to see how the Order rate is supposed to be connected. | sup, deliv |
| how do I use the delay? | 200 | The delay is currently not being used in the model. Look at the links connected to the Delivery delay node to see how it is being used. | del, deliv |
| ok, what next? *(with previous exchange as history)* | 503 | provider: timeout | — |

